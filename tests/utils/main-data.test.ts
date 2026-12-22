import { applyMainData, EMPTY_SYNC_STATE, SyncState } from '@/utils/main-data';
import { MainData, TorrentInfo } from '@/types/api';

const torrent = (hash: string, extra = {}) =>
  ({ hash, name: hash, progress: 0.5, ...extra }) as unknown as TorrentInfo;
const delta = (extra: object) => ({ rid: 2, full_update: false, ...extra }) as unknown as MainData;

const prev: SyncState = {
  torrents: [torrent('a'), torrent('b')],
  categories: { tv: { name: 'tv', savePath: '/tv' } },
  tags: ['x'],
  serverState: { dl_info_speed: 1 },
};

describe('applyMainData', () => {
  it('returns the previous state itself when nothing changed', () => {
    expect(applyMainData(prev, delta({ torrents: {} }), false)).toBe(prev);
  });

  it('merges a partial torrent and leaves the others untouched', () => {
    const next = applyMainData(prev, delta({ torrents: { b: { dlspeed: 9 } } }), false);
    expect(next.torrents[0]).toBe(prev.torrents[0]);
    expect(next.torrents[1]).toMatchObject({ hash: 'b', name: 'b', dlspeed: 9 });
    expect(next.categories).toBe(prev.categories);
    expect(next.tags).toBe(prev.tags);
  });

  it('adds and removes torrents, defaulting an invalid progress', () => {
    const next = applyMainData(
      prev,
      delta({ torrents: { c: { name: 'c' } }, torrents_removed: ['a'] }),
      false,
    );
    expect(next.torrents.map((t) => t.hash)).toEqual(['b', 'c']);
    expect(next.torrents[1].progress).toBe(0);
  });

  it('keeps a category save path when only other fields (or none) are sent', () => {
    const next = applyMainData(prev, delta({ categories: { tv: {} } }), false);
    expect(next.categories.tv).toEqual({ name: 'tv', savePath: '/tv' });
    const moved = applyMainData(prev, delta({ categories: { tv: { savePath: '/new' } } }), false);
    expect(moved.categories.tv).toEqual({ name: 'tv', savePath: '/new' });
  });

  it('adds and removes categories and tags, and merges server state', () => {
    const next = applyMainData(
      prev,
      delta({
        categories: { film: { name: 'film', savePath: '' } },
        categories_removed: ['tv'],
        tags: ['y'],
        tags_removed: ['x'],
        server_state: { up_info_speed: 2 },
      }),
      false,
    );
    expect(Object.keys(next.categories)).toEqual(['film']);
    expect(next.tags).toEqual(['y']);
    expect(next.serverState).toEqual({ dl_info_speed: 1, up_info_speed: 2 });
  });

  it('replaces everything on a full update', () => {
    const next = applyMainData(prev, delta({ torrents: { z: torrent('z') } }), true);
    expect(next.torrents.map((t) => t.hash)).toEqual(['z']);
    expect(next).toMatchObject({ categories: {}, tags: [], serverState: null });
    expect(applyMainData(prev, delta({}), true)).toEqual(EMPTY_SYNC_STATE);
  });
});
