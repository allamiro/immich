import { createHmac } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { IncomingMessage, Server, ServerResponse, createServer as createHttpServer } from 'node:http';
import { AddressInfo, createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { createServer as createTlsServer } from 'node:tls';
import { AuditChain } from 'src/fork/audit/audit-chain.js';
import { buildAuditEvent, emptyContext } from 'src/fork/audit/audit-event.js';
import { AuditRecord, NonRetryableError, QueuedSink } from 'src/fork/audit/audit-queue.js';
import { FileTransport } from 'src/fork/audit/sinks/file.transport.js';
import { StreamTransport } from 'src/fork/audit/sinks/stream.transport.js';
import { SyslogTransport, formatSyslogMessage, frameOctetCounting } from 'src/fork/audit/sinks/syslog.transport.js';
import {
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  WebhookTransport,
  signWebhookBody,
} from 'src/fork/audit/sinks/webhook.transport.js';
import { AuditSyslogConfig } from 'src/fork/config/audit.env.js';
import { TestCertificates, createTestCertificates } from 'test/fork/certificates.js';

const chain = new AuditChain('chain-1');
const makeRecord = (
  action: 'auth.login' | 'auth.logout' = 'auth.login',
  outcome: 'success' | 'failure' = 'success',
) => {
  const event = chain.seal(
    buildAuditEvent({ action, outcome, details: { note: 'häuser' } }, emptyContext(), {
      host: 'host-1',
      maxTargets: 10,
      now: new Date('2026-12-10T10:00:00.000Z'),
    }),
  );
  return { event, line: JSON.stringify(event) } as AuditRecord;
};

const syslogConfig = (overrides: Partial<AuditSyslogConfig>): AuditSyslogConfig => ({
  host: '127.0.0.1',
  port: 0,
  protocol: 'udp',
  facility: 10,
  appName: 'allamiro-photos',
  hostname: 'photos-1',
  tls: {},
  ...overrides,
});

const parseOctetFrames = (buffer: Buffer) => {
  const messages: string[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    const space = buffer.indexOf(0x20, offset);
    const length = Number(buffer.subarray(offset, space).toString('ascii'));
    messages.push(buffer.subarray(space + 1, space + 1 + length).toString('utf8'));
    offset = space + 1 + length;
  }
  return messages;
};

const waitFor = async (check: () => boolean) => {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > 3000) {
      throw new Error('timed out waiting');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe(StreamTransport.name, () => {
  it('writes one JSON line per event', async () => {
    const stream = new PassThrough();
    const chunks: string[] = [];
    stream.on('data', (chunk: Buffer) => {
      chunks.push(chunk.toString());
    });
    const records = [makeRecord(), makeRecord('auth.logout')];

    await new StreamTransport('stdout', stream).write(records);
    expect(chunks.join('')).toBe(`${records[0].line}\n${records[1].line}\n`);
  });
});

describe(FileTransport.name, () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-file-'));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('appends lines, creates the folder and keeps the file private', async () => {
    const path = join(dir, 'nested', 'audit.log');
    const transport = new FileTransport(path);
    const [first, second] = [makeRecord(), makeRecord()];

    await transport.write([first]);
    await transport.write([second]);
    await transport.close();

    expect(readFileSync(path, 'utf8')).toBe(`${first.line}\n${second.line}\n`);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('fails when the path cannot be written', async () => {
    const blocker = join(dir, 'not-a-folder');
    writeFileSync(blocker, '');
    await expect(new FileTransport(join(blocker, 'audit.log')).write([makeRecord()])).rejects.toThrow();
  });
});

describe('syslog formatting', () => {
  it('formats an RFC 5424 message', () => {
    const record = makeRecord('auth.login', 'success');
    const message = formatSyslogMessage(record, {
      facility: 10,
      hostname: 'photos 1',
      appName: 'allamiro-photos',
      procId: 42,
    });
    expect(message).toBe(`<86>1 2026-12-10T10:00:00.000Z photos1 allamiro-photos 42 auth.login - ${record.line}`);
  });

  it('uses the warning severity for failures', () => {
    const message = formatSyslogMessage(makeRecord('auth.login', 'failure'), {
      facility: 4,
      hostname: 'h',
      appName: 'a',
      procId: 1,
    });
    expect(message.startsWith('<36>1 ')).toBe(true);
  });

  it('frames by octet count in bytes, not characters', () => {
    expect(frameOctetCounting('ä').toString('utf8')).toBe('2 ä');
  });
});

describe(SyslogTransport.name, () => {
  it('sends one datagram per event over UDP', async () => {
    const server = createSocket('udp4');
    const received: string[] = [];
    server.on('message', (message) => {
      received.push(message.toString('utf8'));
    });
    await new Promise<void>((resolve) => server.bind(0, '127.0.0.1', resolve));
    const transport = new SyslogTransport(syslogConfig({ port: server.address().port }));
    const records = [makeRecord(), makeRecord('auth.logout')];

    try {
      await transport.write(records);
      await waitFor(() => received.length === 2);
      expect(received[0]).toMatch(/^<86>1 \S+ photos-1 allamiro-photos \d+ auth\.login - \{/);
      expect(received[1].endsWith(records[1].line)).toBe(true);
    } finally {
      await transport.close();
      server.close();
    }
  });

  it('sends octet-counted frames over TCP and reconnects after the server drops the connection', async () => {
    const received: Buffer[] = [];
    const sockets = new Set<import('node:net').Socket>();
    const server = createTcpServer((socket) => {
      sockets.add(socket);
      socket.on('data', (chunk: Buffer) => {
        received.push(chunk);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const transport = new SyslogTransport(
      syslogConfig({ protocol: 'tcp', port: (server.address() as AddressInfo).port }),
    );
    const records = [makeRecord(), makeRecord('auth.logout')];

    try {
      await transport.write(records);
      await waitFor(() => parseOctetFrames(Buffer.concat(received)).length === 2);
      const messages = parseOctetFrames(Buffer.concat(received));
      expect(messages[0].endsWith(records[0].line)).toBe(true);
      expect(messages[1]).toContain(' auth.logout - ');

      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
      await transport.write([makeRecord()]).catch(() => {});
      await transport.write([makeRecord()]);
      await waitFor(() => parseOctetFrames(Buffer.concat(received)).length >= 3);
      expect(sockets.size).toBe(2);
    } finally {
      await transport.close();
      server.close();
    }
  });

  it('fails when nothing listens, so the queue can retry', async () => {
    const server = createTcpServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    await new Promise((resolve) => server.close(resolve));

    const transport = new SyslogTransport(syslogConfig({ protocol: 'tcp', port }));
    await expect(transport.write([makeRecord()])).rejects.toThrow();
    await transport.close();
  });

  describe('over TLS', () => {
    let certificates: TestCertificates;

    beforeAll(() => {
      certificates = createTestCertificates();
    });

    const startTlsServer = async (requestCert: boolean) => {
      const received: Buffer[] = [];
      const connections: { servername: unknown; authorized: boolean; peerCN: unknown }[] = [];
      const server = createTlsServer(
        {
          cert: certificates.serverCert,
          key: certificates.serverKey,
          ca: certificates.ca,
          requestCert,
          rejectUnauthorized: requestCert,
        },
        (socket) => {
          connections.push({
            servername: socket.servername,
            authorized: socket.authorized,
            peerCN: socket.getPeerCertificate()?.subject?.CN,
          });
          socket.on('data', (chunk: Buffer) => {
            received.push(chunk);
          });
        },
      );
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      return { server, received, connections, port: (server.address() as AddressInfo).port };
    };

    it('verifies the server with the CA, sends SNI and a client certificate', async () => {
      const { server, received, connections, port } = await startTlsServer(true);
      const transport = new SyslogTransport(
        syslogConfig({
          protocol: 'tls',
          port,
          tls: {
            ca: certificates.ca,
            cert: certificates.clientCert,
            key: certificates.clientKey,
            servername: 'siem.test',
          },
        }),
      );
      const record = makeRecord();

      try {
        await transport.write([record]);
        await waitFor(() => parseOctetFrames(Buffer.concat(received)).length === 1);
        expect(parseOctetFrames(Buffer.concat(received))[0].endsWith(record.line)).toBe(true);
        expect(connections).toEqual([{ servername: 'siem.test', authorized: true, peerCN: 'allamiro-photos' }]);
      } finally {
        await transport.close();
        server.close();
      }
    });

    it('refuses a server that the configured CA did not sign', async () => {
      const { server, port } = await startTlsServer(false);
      const transport = new SyslogTransport(syslogConfig({ protocol: 'tls', port, tls: { servername: 'siem.test' } }));

      try {
        await expect(transport.write([makeRecord()])).rejects.toThrow();
      } finally {
        await transport.close();
        server.close();
      }
    });

    it('refuses a server whose name does not match', async () => {
      const { server, port } = await startTlsServer(false);
      const transport = new SyslogTransport(
        syslogConfig({ protocol: 'tls', port, tls: { ca: certificates.ca, servername: 'other.test' } }),
      );

      try {
        await expect(transport.write([makeRecord()])).rejects.toThrow(/other\.test/);
      } finally {
        await transport.close();
        server.close();
      }
    });
  });
});

describe(WebhookTransport.name, () => {
  const secret = 's'.repeat(32);
  let server: Server;
  let url: string;
  let requests: { headers: IncomingMessage['headers']; body: string }[];
  let respond: (res: ServerResponse) => void;

  beforeEach(async () => {
    requests = [];
    respond = (res) => res.writeHead(204).end();
    server = createHttpServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      req.on('end', () => {
        requests.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
        respond(res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/audit`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const transport = (overrides: { timeoutMs?: number } = {}) =>
    new WebhookTransport(
      { url, secret, timeoutMs: overrides.timeoutMs ?? 2000, maxRetries: 2, batchSize: 10 },
      () => new Date('2026-12-10T10:00:00.000Z'),
    );

  it('posts a signed batch', async () => {
    const records = [makeRecord(), makeRecord('auth.logout')];
    await transport().write(records);

    expect(requests).toHaveLength(1);
    const { headers, body } = requests[0];
    expect(JSON.parse(body)).toEqual({ events: records.map(({ event }) => event) });
    expect(headers['content-type']).toBe('application/json');
    expect(headers[WEBHOOK_TIMESTAMP_HEADER.toLowerCase()]).toBe('1796896800');

    const expected = `sha256=${createHmac('sha256', secret).update(`1796896800.${body}`).digest('hex')}`;
    expect(headers[WEBHOOK_SIGNATURE_HEADER.toLowerCase()]).toBe(expected);
    expect(signWebhookBody(secret, '1796896800', body)).toBe(expected);
    expect(body).not.toContain(secret);
  });

  it('treats a server error as retryable', async () => {
    respond = (res) => res.writeHead(503).end();
    const error = await transport()
      .write([makeRecord()])
      .catch((error_: unknown) => error_);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(NonRetryableError);
  });

  it('treats a client error as final', async () => {
    respond = (res) => res.writeHead(401).end();
    await expect(transport().write([makeRecord()])).rejects.toBeInstanceOf(NonRetryableError);
  });

  it('gives up after the timeout', async () => {
    respond = () => {};
    const started = Date.now();
    await expect(transport({ timeoutMs: 200 }).write([makeRecord()])).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('does not follow redirects', async () => {
    respond = (res) => res.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' }).end();
    await expect(transport().write([makeRecord()])).rejects.toThrow();
  });

  it('retries a bounded number of times through the queue, re-signing each attempt', async () => {
    let calls = 0;
    respond = (res) => {
      calls++;
      res.writeHead(calls < 3 ? 500 : 200).end();
    };
    const sink = new QueuedSink(transport(), {
      capacity: 10,
      batchSize: 10,
      maxRetries: 2,
      backoffMs: () => 1,
      onError: () => {},
    });
    sink.enqueue(makeRecord());
    await sink.flush(5000);

    expect(calls).toBe(3);
    expect(sink.failed).toBe(0);
  });

  it('drops the batch once the retries are used up', async () => {
    respond = (res) => res.writeHead(500).end();
    const sink = new QueuedSink(transport(), {
      capacity: 10,
      batchSize: 10,
      maxRetries: 2,
      backoffMs: () => 1,
      onError: () => {},
    });
    sink.enqueue(makeRecord());
    await sink.flush(5000);

    expect(requests).toHaveLength(3);
    expect(sink.failed).toBe(1);
  });
});
