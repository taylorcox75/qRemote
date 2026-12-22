/**
 * main-data.ts — pure merge of a `sync/maindata` response into the last known
 * torrent list state.
 *
 * An incremental response only carries what changed, so everything it doesn't
 * mention keeps its previous reference (and an empty one returns `prev`
 * itself). TorrentContext relies on that to skip re-renders on idle polls.
 */
import { Category, MainData, ServerState, TorrentInfo } from '@/types/api';

export interface SyncState {
  torrents: TorrentInfo[];
  categories: { [name: string]: Category };
  tags: string[];
  serverState: Partial<ServerState> | null;
}

export const EMPTY_SYNC_STATE: SyncState = {
  torrents: [],
  categories: {},
  tags: [],
  serverState: null,
};

function withValidProgress(torrent: TorrentInfo): TorrentInfo {
  return typeof torrent.progress !== 'number' || isNaN(torrent.progress)
    ? { ...torrent, progress: 0 }
    : torrent;
}

function hasKeys(value: object | null | undefined): boolean {
  return !!value && Object.keys(value).length > 0;
}

function mergeTorrents(prev: TorrentInfo[], data: MainData): TorrentInfo[] {
  const removed = data.torrents_removed ?? [];
  if (!hasKeys(data.torrents) && removed.length === 0) return prev;

  const byHash = new Map(prev.map((t) => [t.hash, t]));
  Object.entries(data.torrents ?? {}).forEach(([hash, update]) => {
    byHash.set(hash, withValidProgress({ ...byHash.get(hash), ...update, hash }));
  });
  removed.forEach((hash) => byHash.delete(hash));
  return Array.from(byHash.values());
}

function mergeCategories(
  prev: SyncState['categories'],
  data: MainData,
): { [name: string]: Category } {
  const removed = data.categories_removed ?? [];
  if (!hasKeys(data.categories) && removed.length === 0) return prev;

  const next = { ...prev };
  // qBittorrent 5.x sends only a category's changed fields, so merge into the
  // known one: replacing it dropped the save path when something else changed.
  Object.entries(data.categories ?? {}).forEach(([name, update]) => {
    next[name] = { ...next[name], ...update };
  });
  removed.forEach((name) => delete next[name]);
  return next;
}

function mergeTags(prev: string[], data: MainData): string[] {
  const added = data.tags ?? [];
  const removed = data.tags_removed ?? [];
  if (added.length === 0 && removed.length === 0) return prev;
  return [...new Set([...prev, ...added])].filter((tag) => !removed.includes(tag));
}

/** `full` = the response replaces everything (`full_update`, or rid 0). */
export function applyMainData(prev: SyncState, data: MainData, full: boolean): SyncState {
  if (full) {
    return {
      torrents: Object.values(data.torrents ?? {})
        .filter((t) => !!t?.hash)
        .map(withValidProgress),
      categories: data.categories ?? {},
      tags: data.tags ?? [],
      serverState: data.server_state ?? null,
    };
  }

  const torrents = mergeTorrents(prev.torrents, data);
  const categories = mergeCategories(prev.categories, data);
  const tags = mergeTags(prev.tags, data);
  const serverState = hasKeys(data.server_state)
    ? { ...prev.serverState, ...data.server_state }
    : prev.serverState;

  const unchanged =
    torrents === prev.torrents &&
    categories === prev.categories &&
    tags === prev.tags &&
    serverState === prev.serverState;
  return unchanged ? prev : { torrents, categories, tags, serverState };
}
