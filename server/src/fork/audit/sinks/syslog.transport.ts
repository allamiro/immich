import { Socket as UdpSocket, createSocket } from 'node:dgram';
import { Socket, connect as connectTcp, isIP, isIPv6 } from 'node:net';
import { hostname } from 'node:os';
import { connect as connectTls } from 'node:tls';
import { AuditRecord, AuditTransport, SealedAuditEvent } from 'src/fork/audit/audit-queue.js';
import { AuditSyslogConfig } from 'src/fork/config/audit.env.js';

const severityInformational = 6;
const severityWarning = 4;
const connectTimeoutMs = 10_000;
const writeTimeoutMs = 10_000;

const printable = (value: string, maxLength: number) => {
  const cleaned = value.replaceAll(/[^!-~]/g, '').slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : '-';
};

export const formatSyslogMessage = (
  record: AuditRecord,
  options: { facility: number; hostname: string; appName: string; procId: number },
) => {
  const event: SealedAuditEvent = record.event;
  const severity =
    event.outcome === 'success' && event.action !== 'audit.events_dropped' ? severityInformational : severityWarning;
  const priority = options.facility * 8 + severity;
  const header = [
    `<${priority}>1`,
    event.timestamp,
    printable(options.hostname, 255),
    printable(options.appName, 48),
    String(options.procId),
    printable(event.action, 32),
    '-',
  ].join(' ');
  return `${header} ${record.line}`;
};

export const frameOctetCounting = (message: string) => {
  const payload = Buffer.from(message, 'utf8');
  return Buffer.concat([Buffer.from(`${payload.length} `, 'ascii'), payload]);
};

const withTimeout = <T>(promise: Promise<T>, ms: number, message: string, onTimeout: () => void) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new Error(message));
    }, ms);
    timer.unref();
    promise
      .then((value) => resolve(value))
      .catch((error: unknown) => reject(error as Error))
      .finally(() => clearTimeout(timer));
  });

export class SyslogTransport implements AuditTransport {
  readonly name: string;
  private udp?: UdpSocket;
  private socket?: Socket;
  private connecting?: Promise<Socket>;
  private formatOptions: Parameters<typeof formatSyslogMessage>[1];

  constructor(private config: AuditSyslogConfig) {
    this.name = `syslog-${config.protocol}`;
    this.formatOptions = {
      facility: config.facility,
      hostname: config.hostname ?? hostname(),
      appName: config.appName,
      procId: process.pid,
    };
  }

  async write(records: AuditRecord[]): Promise<void> {
    const messages = records.map((record) => formatSyslogMessage(record, this.formatOptions));
    if (this.config.protocol === 'udp') {
      for (const message of messages) {
        await this.sendUdp(Buffer.from(message, 'utf8'));
      }
      return;
    }

    const socket = await this.getSocket();
    const payload = Buffer.concat(messages.map((message) => frameOctetCounting(message)));
    await withTimeout(
      new Promise<void>((resolve, reject) => socket.write(payload, (error) => (error ? reject(error) : resolve()))),
      writeTimeoutMs,
      'syslog write timed out',
      () => socket.destroy(),
    );
  }

  private sendUdp(message: Buffer) {
    if (!this.udp) {
      this.udp = createSocket(isIPv6(this.config.host) ? 'udp6' : 'udp4');
      this.udp.on('error', () => this.resetUdp());
      this.udp.unref();
    }
    const udp = this.udp;
    return new Promise<void>((resolve, reject) =>
      udp.send(message, this.config.port, this.config.host, (error) => (error ? reject(error) : resolve())),
    );
  }

  private resetUdp() {
    const udp = this.udp;
    this.udp = undefined;
    try {
      udp?.close();
    } catch {
      return;
    }
  }

  private getSocket(): Promise<Socket> {
    if (this.socket && !this.socket.destroyed) {
      return Promise.resolve(this.socket);
    }

    this.connecting ??= this.connect().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private connect(): Promise<Socket> {
    const { host, port, protocol, tls } = this.config;
    const socket =
      protocol === 'tls'
        ? connectTls({
            host,
            port,
            ca: tls.ca,
            cert: tls.cert,
            key: tls.key,
            servername: tls.servername ?? (isIP(host) ? undefined : host),
          })
        : connectTcp({ host, port });
    const ready = protocol === 'tls' ? 'secureConnect' : 'connect';

    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      if (this.socket === socket) {
        this.socket = undefined;
      }
    });
    socket.on('data', () => {});

    return withTimeout(
      new Promise<Socket>((resolve, reject) => {
        socket.once(ready, () => {
          socket.setKeepAlive(true);
          socket.unref();
          this.socket = socket;
          resolve(socket);
        });
        socket.once('error', reject);
      }),
      connectTimeoutMs,
      'syslog connection timed out',
      () => socket.destroy(),
    );
  }

  close() {
    this.resetUdp();
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      socket.end(() => resolve());
      setTimeout(() => {
        socket.destroy();
        resolve();
      }, 1000).unref();
    });
  }
}
