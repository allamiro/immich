import { AuditChain, GENESIS_HASH, canonicalJson, hashEvent, verifyAuditLines } from 'src/fork/audit/audit-chain.js';

const sealMany = (chain: AuditChain, count: number, label = 'event') =>
  Array.from({ length: count }, (_, index) => chain.seal({ action: `${label}-${index}`, details: { index } }));

const lines = (events: object[]) => events.map((event) => JSON.stringify(event));

describe('canonicalJson', () => {
  it('sorts keys at every level and drops undefined values', () => {
    expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe('{"a":{"d":[{"y":2,"z":1}]},"b":1}');
  });

  it('does not depend on key order', () => {
    expect(hashEvent({ a: 1, b: 2 })).toBe(hashEvent({ b: 2, a: 1 }));
  });

  it('ignores the hash field itself', () => {
    expect(hashEvent({ a: 1, hash: 'x' })).toBe(hashEvent({ a: 1 }));
  });
});

describe(AuditChain.name, () => {
  it('links every event to the previous one', () => {
    const chain = new AuditChain('chain-1');
    const [first, second] = sealMany(chain, 2);

    expect(first).toMatchObject({ chain: 'chain-1', seq: 1, prevHash: GENESIS_HASH });
    expect(second).toMatchObject({ chain: 'chain-1', seq: 2, prevHash: first.hash });
    expect(first.hash).toBe(hashEvent(first));
    expect(first.hash).toMatch(/^[\da-f]{64}$/);
  });

  it('gives each process its own chain id', () => {
    expect(new AuditChain().id).not.toBe(new AuditChain().id);
  });
});

describe('verifyAuditLines', () => {
  it('accepts an intact chain', () => {
    const report = verifyAuditLines(lines(sealMany(new AuditChain('a'), 5)));
    expect(report).toEqual({
      ok: true,
      chains: [{ chain: 'a', events: 5, firstSeq: 1, lastSeq: 5, firstBreak: null }],
      invalidLines: [],
      ignoredLines: 0,
    });
  });

  it('accepts interleaved chains written by several processes', () => {
    const a = sealMany(new AuditChain('a'), 3, 'a');
    const b = sealMany(new AuditChain('b'), 3, 'b');
    const report = verifyAuditLines(lines([a[0], b[0], b[1], a[1], a[2], b[2]]));

    expect(report.ok).toBe(true);
    expect(report.chains.map(({ chain, events }) => ({ chain, events }))).toEqual([
      { chain: 'a', events: 3 },
      { chain: 'b', events: 3 },
    ]);
  });

  it('detects a modified event', () => {
    const events = sealMany(new AuditChain('a'), 4);
    const tampered = lines(events);
    tampered[2] = tampered[2].replace('"index":2', '"index":7');

    const report = verifyAuditLines(tampered);
    expect(report.ok).toBe(false);
    expect(report.chains[0].firstBreak).toEqual({
      source: 'input',
      line: 3,
      seq: 3,
      problem: expect.stringContaining('modified'),
    });
  });

  it('detects a modified event whose hash was recomputed', () => {
    const events = sealMany(new AuditChain('a'), 4);
    const forged = { ...events[1], details: { index: 99 } };
    forged.hash = hashEvent(forged);

    const report = verifyAuditLines(lines([events[0], forged, events[2], events[3]]));
    expect(report.chains[0].firstBreak).toMatchObject({
      line: 3,
      seq: 3,
      problem: expect.stringContaining('prevHash'),
    });
  });

  it('detects a deleted event', () => {
    const events = sealMany(new AuditChain('a'), 5);
    const report = verifyAuditLines(lines([events[0], events[1], events[3], events[4]]));

    expect(report.ok).toBe(false);
    expect(report.chains[0].firstBreak).toMatchObject({ line: 3, seq: 4, problem: expect.stringContaining('missing') });
  });

  it('detects deleted events at the start of a chain', () => {
    const events = sealMany(new AuditChain('a'), 3);
    const report = verifyAuditLines(lines(events.slice(1)));

    expect(report.chains[0].firstBreak).toMatchObject({
      line: 1,
      seq: 2,
      problem: expect.stringContaining('instead of 1'),
    });
  });

  it('detects reordered events', () => {
    const events = sealMany(new AuditChain('a'), 4);
    const report = verifyAuditLines(lines([events[0], events[2], events[1], events[3]]));

    expect(report.ok).toBe(false);
    expect(report.chains[0].firstBreak).toMatchObject({ line: 2, seq: 3 });
  });

  it('detects a repeated event', () => {
    const events = sealMany(new AuditChain('a'), 3);
    const report = verifyAuditLines(lines([events[0], events[1], events[1], events[2]]));

    expect(report.chains[0].firstBreak).toMatchObject({
      line: 3,
      seq: 2,
      problem: expect.stringContaining('reordered or repeated'),
    });
  });

  it('reports only the first break per chain and keeps checking the other chains', () => {
    const a = sealMany(new AuditChain('a'), 4, 'a');
    const b = sealMany(new AuditChain('b'), 2, 'b');
    const report = verifyAuditLines(lines([a[0], b[0], a[2], a[3], b[1]]));

    expect(report.chains).toEqual([
      expect.objectContaining({ chain: 'a', firstBreak: expect.objectContaining({ line: 3 }) }),
      expect.objectContaining({ chain: 'b', events: 2, firstBreak: null }),
    ]);
  });

  it('rejects lines that are not audit events', () => {
    const report = verifyAuditLines(['not json', '{"level":"info"}', '']);
    expect(report.ok).toBe(false);
    expect(report.invalidLines).toEqual([
      { source: 'input', line: 1, problem: 'not valid JSON' },
      { source: 'input', line: 2, problem: 'not an audit event' },
    ]);
  });

  it('can skip foreign lines, for example in docker logs', () => {
    const events = sealMany(new AuditChain('a'), 2);
    const report = verifyAuditLines(['[Nest] log line', ...lines(events)], { ignoreForeignLines: true });
    expect(report).toMatchObject({ ok: true, ignoredLines: 1 });
  });
});
