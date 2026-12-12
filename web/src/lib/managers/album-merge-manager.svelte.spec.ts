import { albumMergeManager } from '#lib/managers/album-merge-manager.svelte.ts';

describe('AlbumMergeManager', () => {
  it('returns the result of the merge and is idle afterwards', async () => {
    await expect(albumMergeManager.run('album-1', () => Promise.resolve(true))).resolves.toBe(true);
    expect(albumMergeManager.isMerging('album-1')).toBe(false);
  });

  it('skips a second merge of the same album while one is running', async () => {
    const merge = Promise.withResolvers<boolean>();
    const second = vi.fn(() => Promise.resolve(true));

    const first = albumMergeManager.run('album-1', () => merge.promise);
    expect(albumMergeManager.isMerging('album-1')).toBe(true);
    await expect(albumMergeManager.run('album-1', second)).resolves.toBeUndefined();
    expect(second).not.toHaveBeenCalled();

    merge.resolve(true);
    await expect(first).resolves.toBe(true);
    expect(albumMergeManager.isMerging('album-1')).toBe(false);
  });

  it('runs merges of different albums at the same time', async () => {
    const merge = Promise.withResolvers<boolean>();

    const first = albumMergeManager.run('album-1', () => merge.promise);
    await expect(albumMergeManager.run('album-2', () => Promise.resolve(false))).resolves.toBe(false);
    expect(albumMergeManager.isMerging('album-1')).toBe(true);
    expect(albumMergeManager.isMerging('album-2')).toBe(false);

    merge.resolve(true);
    await first;
  });

  it('is idle again after a merge fails', async () => {
    await expect(albumMergeManager.run('album-1', () => Promise.reject(new Error('failed')))).rejects.toThrow('failed');
    expect(albumMergeManager.isMerging('album-1')).toBe(false);
  });
});
