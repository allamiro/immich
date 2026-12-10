import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable, Writable } from 'node:stream';
import { AuditVerifier, VerifyReport } from 'src/fork/audit/audit-chain.js';

export const verifyUsage = `Usage: allamiro-audit-verify [--ignore-foreign-lines] [--json] [file ...]

Checks the hash chains of Allamiro Photos audit log files. Pass rotated files oldest first.
With no file, or with -, reads standard input.

  --ignore-foreign-lines  skip lines that are not audit events (for example docker logs output)
  --json                  print the report as JSON

Exit code: 0 when every chain is intact, 1 when a chain is broken or a line is invalid, 2 on a usage or read error.`;

export const formatVerifyReport = (report: VerifyReport): string[] => {
  const lines: string[] = [];
  for (const chain of report.chains) {
    if (chain.firstBreak) {
      const { source, line, seq, problem } = chain.firstBreak;
      lines.push(`BROKEN chain ${chain.chain}: ${source}:${line} (seq ${seq ?? '-'}): ${problem}`);
    } else {
      lines.push(`ok     chain ${chain.chain}: ${chain.events} events, seq ${chain.firstSeq}..${chain.lastSeq}`);
    }
  }

  for (const invalid of report.invalidLines) {
    lines.push(`INVALID ${invalid.source}:${invalid.line}: ${invalid.problem}`);
  }

  if (report.ignoredLines > 0) {
    lines.push(`ignored ${report.ignoredLines} line(s) that are not audit events`);
  }

  const broken = report.chains.filter((chain) => chain.firstBreak).length;
  lines.push(
    report.ok
      ? `OK: ${report.chains.length} chain(s) intact`
      : `FAILED: ${broken} broken chain(s), ${report.invalidLines.length} invalid line(s)`,
  );
  return lines;
};

type VerifyIo = { stdin: Readable; stdout: Writable; stderr: Writable };

const readInto = async (verifier: AuditVerifier, input: Readable, source: string) => {
  const reader = createInterface({ input, crlfDelay: Infinity });
  for await (const line of reader) {
    verifier.addLine(line, source);
  }
};

export const runVerify = async (args: string[], io: VerifyIo): Promise<number> => {
  const flags = new Set(args.filter((arg) => arg.startsWith('--')));
  const files = args.filter((arg) => !arg.startsWith('--'));
  const known = new Set(['--ignore-foreign-lines', '--json', '--help']);
  const unknown = [...flags.difference(known)];
  if (flags.has('--help') || unknown.length > 0) {
    io.stderr.write(`${unknown.length > 0 ? `Unknown option: ${unknown.join(', ')}\n` : ''}${verifyUsage}\n`);
    return flags.has('--help') && unknown.length === 0 ? 0 : 2;
  }

  const verifier = new AuditVerifier({ ignoreForeignLines: flags.has('--ignore-foreign-lines') });
  try {
    if (files.length === 0) {
      await readInto(verifier, io.stdin, 'stdin');
    }
    for (const file of files) {
      await (file === '-' ? readInto(verifier, io.stdin, 'stdin') : readInto(verifier, createReadStream(file), file));
    }
  } catch (error) {
    io.stderr.write(`Cannot read audit log: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  const report = verifier.report();
  io.stdout.write(
    flags.has('--json') ? `${JSON.stringify(report, null, 2)}\n` : `${formatVerifyReport(report).join('\n')}\n`,
  );
  return report.ok ? 0 : 1;
};
