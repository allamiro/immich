import { changedKeyPaths } from 'src/fork/audit/audit-config-diff.js';

describe('changedKeyPaths', () => {
  it('lists the changed leaf paths only', () => {
    expect(
      changedKeyPaths(
        { oauth: { enabled: false, clientSecret: 'old', scope: 'openid' }, ffmpeg: { crf: 23 }, list: [1, 2] },
        { oauth: { enabled: true, clientSecret: 'new', scope: 'openid' }, ffmpeg: { crf: 23 }, list: [1, 3] },
      ),
    ).toEqual(['list', 'oauth.clientSecret', 'oauth.enabled']);
  });

  it('includes added and removed keys', () => {
    expect(changedKeyPaths({ a: { b: 1 } }, { a: { c: 1 } })).toEqual(['a.b', 'a.c']);
  });

  it('returns nothing for equal configs', () => {
    expect(changedKeyPaths({ a: { b: [1] } }, { a: { b: [1] } })).toEqual([]);
  });

  it('never returns values', () => {
    const paths = changedKeyPaths({ smtp: { password: 'old-secret' } }, { smtp: { password: 'new-secret' } });
    expect(JSON.stringify(paths)).not.toMatch(/secret"/);
    expect(paths).toEqual(['smtp.password']);
  });
});
