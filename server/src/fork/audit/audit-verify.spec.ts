import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { AuditChain } from 'src/fork/audit/audit-chain.js';
import { runVerify } from 'src/fork/audit/audit-verify.js';

const collect = () => {
  const stream = new PassThrough();
  let text = '';
  stream.on('data', (chunk: Buffer) => (text += chunk.toString()));
  return { stream, text: () => text };
};

const run = async (args: string[], stdinText = '') => {
  const stdout = collect();
  const stderr = collect();
  const code = await runVerify(args, {
    stdin: Readable.from([stdinText]),
    stdout: stdout.stream,
    stderr: stderr.stream,
  });
  return { code, stdout: stdout.text(), stderr: stderr.text() };
};

const chainLines = (count: number) => {
  const chain = new AuditChain('a');
  return Array.from({ length: count }, (_, index) => JSON.stringify(chain.seal({ action: 'auth.login', index })));
};

describe('allamiro-audit-verify', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-verify-'));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('exits 0 for intact files, read in the given order', async () => {
    const lines = chainLines(4);
    writeFileSync(join(dir, 'audit.log.1'), `${lines.slice(0, 2).join('\n')}\n`);
    writeFileSync(join(dir, 'audit.log'), `${lines.slice(2).join('\n')}\n`);

    const { code, stdout } = await run([join(dir, 'audit.log.1'), join(dir, 'audit.log')]);
    expect(code).toBe(0);
    expect(stdout).toContain('ok     chain a: 4 events, seq 1..4');
    expect(stdout).toContain('OK: 1 chain(s) intact');
  });

  it('exits 1 and names the file and line of the first break', async () => {
    const lines = chainLines(3);
    const file = join(dir, 'audit.log');
    writeFileSync(file, `${lines[0]}\n${lines[2]}\n`);

    const { code, stdout } = await run([file]);
    expect(code).toBe(1);
    expect(stdout).toContain(`BROKEN chain a: ${file}:2 (seq 3)`);
  });

  it('reads standard input', async () => {
    const { code } = await run([], `${chainLines(2).join('\n')}\n`);
    expect(code).toBe(0);
  });

  it('can print JSON', async () => {
    const { code, stdout } = await run(['--json', '-'], `${chainLines(1)[0]}\n`);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, chains: [{ chain: 'a', events: 1 }] });
  });

  it('skips foreign lines only when asked', async () => {
    const input = `[Nest] 1 - LOG\n${chainLines(1)[0]}\n`;
    const strict = await run([], input);
    const lenient = await run(['--ignore-foreign-lines'], input);
    expect(strict.code).toBe(1);
    expect(lenient.code).toBe(0);
  });

  it('exits 2 for a missing file or an unknown option', async () => {
    const missing = await run([join(dir, 'missing.log')]);
    expect(missing.code).toBe(2);
    const { code, stderr } = await run(['--strict']);
    expect(code).toBe(2);
    expect(stderr).toContain('Unknown option: --strict');
  });
});
