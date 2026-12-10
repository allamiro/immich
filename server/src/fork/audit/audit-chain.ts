import { createHash, randomUUID } from 'node:crypto';

export const GENESIS_HASH = '0'.repeat(64);

export type ChainFields = { chain: string; seq: number; prevHash: string; hash: string };

const canonicalValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalValue(item));
  }

  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).toSorted()) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== undefined) {
        sorted[key] = canonicalValue(item);
      }
    }
    return sorted;
  }

  return value;
};

export const canonicalJson = (value: unknown) => JSON.stringify(canonicalValue(value));

export const hashEvent = (event: Record<string, unknown>) => {
  const { hash: _, ...content } = event;
  return createHash('sha256').update(canonicalJson(content)).digest('hex');
};

export class AuditChain {
  private seq = 0;
  private prevHash = GENESIS_HASH;

  constructor(readonly id: string = randomUUID()) {}

  seal<T extends Record<string, unknown>>(event: T): T & ChainFields {
    const unsealed = { ...event, chain: this.id, seq: this.seq + 1, prevHash: this.prevHash };
    const hash = hashEvent(unsealed);
    this.seq = unsealed.seq;
    this.prevHash = hash;
    return { ...unsealed, hash };
  }
}

export type ChainBreak = { source: string; line: number; seq: number | null; problem: string };

export type ChainReport = {
  chain: string;
  events: number;
  firstSeq: number;
  lastSeq: number;
  firstBreak: ChainBreak | null;
};

export type VerifyReport = {
  ok: boolean;
  chains: ChainReport[];
  invalidLines: { source: string; line: number; problem: string }[];
  ignoredLines: number;
};

type ChainState = ChainReport & { prevHash: string };

const parseEvent = (text: string): Record<string, unknown> | undefined => {
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    return;
  }
};

const isChained = (event: Record<string, unknown>) =>
  typeof event.chain === 'string' &&
  Number.isSafeInteger(event.seq) &&
  typeof event.prevHash === 'string' &&
  typeof event.hash === 'string';

const checkLink = (state: ChainState, event: Record<string, unknown> & ChainFields): string | undefined => {
  if (hashEvent(event) !== event.hash) {
    return 'hash does not match the event content (event was modified)';
  }

  const expectedSeq = state.lastSeq + 1;
  if (event.seq < expectedSeq) {
    return `sequence ${event.seq} after ${state.lastSeq} (events reordered or repeated)`;
  }

  if (event.seq > expectedSeq) {
    return `sequence jumps from ${state.lastSeq} to ${event.seq} (${event.seq - expectedSeq} event(s) missing or reordered)`;
  }

  if (event.prevHash !== state.prevHash) {
    return 'prevHash does not match the previous event (chain was altered)';
  }
};

export class AuditVerifier {
  private chains = new Map<string, ChainState>();
  private invalidLines: VerifyReport['invalidLines'] = [];
  private ignoredLines = 0;
  private lineNumbers = new Map<string, number>();

  constructor(private options: { ignoreForeignLines?: boolean } = {}) {}

  addLine(text: string, source = 'input') {
    const line = (this.lineNumbers.get(source) ?? 0) + 1;
    this.lineNumbers.set(source, line);
    if (text.trim() === '') {
      return;
    }

    const event = parseEvent(text.trim());
    if (!event || !isChained(event)) {
      if (this.options.ignoreForeignLines) {
        this.ignoredLines++;
      } else {
        this.invalidLines.push({ source, line, problem: event ? 'not an audit event' : 'not valid JSON' });
      }
      return;
    }

    this.addEvent(source, line, event as Record<string, unknown> & ChainFields);
  }

  private addEvent(source: string, line: number, event: Record<string, unknown> & ChainFields) {
    let state = this.chains.get(event.chain);
    if (!state) {
      state = {
        chain: event.chain,
        events: 0,
        firstSeq: event.seq,
        lastSeq: 0,
        prevHash: GENESIS_HASH,
        firstBreak: null,
      };
      this.chains.set(event.chain, state);
      if (event.seq !== 1) {
        state.firstBreak = {
          source,
          line,
          seq: event.seq,
          problem: `chain starts at sequence ${event.seq} instead of 1 (earlier events missing)`,
        };
      }
    }

    state.events++;
    if (state.firstBreak) {
      return;
    }

    const problem = checkLink(state, event);
    if (problem) {
      state.firstBreak = { source, line, seq: event.seq, problem };
      return;
    }

    state.lastSeq = event.seq;
    state.prevHash = event.hash;
  }

  report(): VerifyReport {
    const chains: ChainReport[] = [];
    for (const { prevHash: _, ...chain } of this.chains.values()) {
      chains.push(chain);
    }
    return {
      ok: this.invalidLines.length === 0 && chains.every((chain) => !chain.firstBreak),
      chains,
      invalidLines: this.invalidLines,
      ignoredLines: this.ignoredLines,
    };
  }
}

export const verifyAuditLines = (lines: Iterable<string>, options?: { ignoreForeignLines?: boolean }) => {
  const verifier = new AuditVerifier(options);
  for (const line of lines) {
    verifier.addLine(line);
  }
  return verifier.report();
};
