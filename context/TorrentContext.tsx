/**
 * TorrentContext.tsx — React Context providing torrent list, categories, tags, and server state via rid-based incremental sync.
 *
 * Key exports: TorrentProvider, useTorrents
 * Known issues: isRecoveringFromBackground was a ref that didn't trigger re-renders (fixed to use state in Task 1.4d).
 */
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ReactNode,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TorrentInfo, MainData, ServerState, Category } from '@/types/api';
import { syncApi } from '@/services/api/sync';
import { useServer } from './ServerContext';
import { getErrorMessage } from '@/utils/error';
import { useReactiveReconnect } from '@/hooks/useReactiveReconnect';
import { LONG_BACKGROUND_THRESHOLD_MS } from '@/constants/timing';
import { runAfterInteractions } from '@/utils/afterInteractions';
import { applyMainData, EMPTY_SYNC_STATE, SyncState } from '@/utils/main-data';

interface TorrentContextType {
  torrents: TorrentInfo[];
  categories: { [name: string]: Category };
  tags: string[];
  serverState: Partial<ServerState> | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  sync: () => Promise<void>;
  isRecoveringFromBackground: boolean;
  initialLoadComplete: boolean;
}

const TorrentContext = createContext<TorrentContextType | undefined>(undefined);

export function TorrentProvider({ children }: { children: ReactNode }) {
  const { isConnected, isReconnecting } = useServer();
  const queryClient = useQueryClient();

  const ridRef = useRef(0);
  const stateRef = useRef<SyncState>(EMPTY_SYNC_STATE);
  const syncVersionRef = useRef(0);
  const requestSeqRef = useRef(0);
  const appliedSeqRef = useRef(0);

  const appStateRef = useRef(AppState.currentState);
  const lastActiveTime = useRef(Date.now());
  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  const [isRecoveringState, setIsRecoveringState] = useState(false);
  const [initialLoadComplete, setInitialLoadComplete] = useState(false);

  // Tracks the most recent successful sync timestamp, and the value it was
  // at when a recovery window started — so the "clear recovery" effect below
  // can tell a genuinely new fetch apart from the stale timestamp that was
  // already sitting there when recovery began. See that effect for why this
  // distinction matters.
  const dataUpdatedAtRef = useRef(0);
  const recoveryBaselineRef = useRef(0);

  const syncQueryFn = useCallback(async (): Promise<SyncState> => {
    const version = syncVersionRef.current;
    const currentRid = ridRef.current;
    const seq = ++requestSeqRef.current;
    const data: MainData = await syncApi.getMainData(currentRid);

    // A full re-sync was requested while this one was in-flight, or a newer
    // sync (e.g. right after an action) already answered — discard side-effects
    if (version !== syncVersionRef.current || seq < appliedSeqRef.current) {
      return stateRef.current;
    }
    appliedSeqRef.current = seq;

    const state = applyMainData(stateRef.current, data, !!data.full_update || currentRid === 0);

    ridRef.current = data.rid;
    stateRef.current = state;
    return state;
  }, []);

  const {
    data: syncData,
    isLoading: queryIsLoading,
    error: queryError,
    dataUpdatedAt,
  } = useQuery<SyncState>({
    queryKey: ['torrents'],
    queryFn: syncQueryFn,
    refetchInterval: isAppActive ? 2000 : false,
    enabled: isConnected,
    // This poll already refetches every 2s — a query-level retry on top of
    // the client's own retry/backoff (services/api/client.ts) is how a dead
    // server turned into a ~2 minute hang instead of a bounded failure (#254).
    retry: 0,
    // applyMainData already keeps references for whatever didn't change, so
    // the default deep comparison of the whole list every 2s is wasted work.
    structuralSharing: false,
  });

  // Until the first sync succeeds, every retry resets the query to "pending" and
  // drops its error, so a sync that keeps failing would never surface one. Hold
  // on to the last failure until data arrives or the connection ends.
  const [lastSyncError, setLastSyncError] = useState<unknown>(null);
  useEffect(() => {
    if (queryError) setLastSyncError(queryError);
    else if (syncData || !isConnected) setLastSyncError(null);
  }, [queryError, syncData, isConnected]);
  const syncError = queryError ?? (isConnected && queryIsLoading ? lastSyncError : null);

  // Mark initial load complete once we receive data (persists across disconnects)
  useEffect(() => {
    if (dataUpdatedAt > 0 && !initialLoadComplete) {
      setInitialLoadComplete(true);
    }
  }, [dataUpdatedAt, initialLoadComplete]);

  // Keep the latest successful-sync timestamp available to the AppState
  // handler (below) without adding it to that effect's own deps.
  useEffect(() => {
    dataUpdatedAtRef.current = dataUpdatedAt;
  }, [dataUpdatedAt]);

  // Clear recovery state only once a fetch *newer than the one already
  // sitting there when recovery started* actually lands. `dataUpdatedAt`
  // being merely nonzero isn't enough — it holds the last successful sync
  // from potentially hours ago, so comparing against 0 cleared this on the
  // very next render, before the foreground re-sync had a chance to run.
  useEffect(() => {
    if (isRecoveringState && dataUpdatedAt > recoveryBaselineRef.current) {
      setIsRecoveringState(false);
    }
  }, [dataUpdatedAt, isRecoveringState]);

  // Safety cap: if a foreground recovery never resolves (e.g. the refetch
  // below got deduped into an already-in-flight poll and no new data ever
  // lands), don't leave the user on a skeleton forever. The normal exits are
  // already bounded — a successful re-sync clears the flag above, and a
  // genuine failure flips isConnected false, which routes to the
  // not-connected screen regardless.
  useEffect(() => {
    if (!isRecoveringState) return undefined;
    const timeout = setTimeout(() => setIsRecoveringState(false), 15000);
    return () => clearTimeout(timeout);
  }, [isRecoveringState]);

  // Reset sync state when disconnected
  useEffect(() => {
    if (!isConnected) {
      ridRef.current = 0;
      stateRef.current = EMPTY_SYNC_STATE;
      syncVersionRef.current++;
      queryClient.removeQueries({ queryKey: ['torrents'] });
    }
  }, [isConnected, queryClient]);

  // Auto-reconnect when the sync fails due to auth or connection failure.
  // Covers: qBittorrent server restart (session invalidated), dev Fast
  // Refresh re-evaluating apiClient (singleton loses cookies/currentServer),
  // and a session that died while the app was backgrounded. Cooldown and
  // trigger conditions live in the shared hook.
  useReactiveReconnect(queryError);

  // Sync as soon as an automatic re-login finishes instead of waiting for the
  // next poll tick. The new session knows nothing of the old rid, so ask for a
  // full update.
  const wasReconnectingRef = useRef(false);
  useEffect(() => {
    const wasReconnecting = wasReconnectingRef.current;
    wasReconnectingRef.current = isReconnecting;
    if (!wasReconnecting || isReconnecting || !isConnected) return;
    syncVersionRef.current++;
    ridRef.current = 0;
    queryClient.invalidateQueries({ queryKey: ['torrents'] });
  }, [isReconnecting, isConnected, queryClient]);

  // AppState handler: background/foreground recovery
  useEffect(() => {
    const handleAppStateChange = async (nextAppState: AppStateStatus) => {
      const previousAppState = appStateRef.current;
      appStateRef.current = nextAppState;
      setIsAppActive(nextAppState === 'active');

      if (previousAppState === 'background' && nextAppState === 'active') {
        const backgroundedMs = Date.now() - lastActiveTime.current;
        lastActiveTime.current = Date.now();

        if (isConnected) {
          // Deliberately NOT eagerly reconnecting here. checkAndReconnect
          // always performs a fresh login (server-manager.ts has no
          // lightweight "is my session still valid" path) — calling it on
          // every foreground return, even when the old session was still
          // fine, was forcing a needless re-login on every single app
          // switch. qBittorrent's search jobs are tied to session state, so
          // that was silently orphaning any in-progress search. If the
          // session actually died while backgrounded, the re-sync below
          // will fail naturally and the reactive effect above (which
          // watches queryError) picks it up and reconnects — but only when
          // it's actually needed.

          if (backgroundedMs < LONG_BACKGROUND_THRESHOLD_MS) {
            // Quick app-switch — nudge an immediate incremental refresh
            // (rid-based, not a full resync) without blocking on it or
            // showing the recovery skeleton. The normal 2s poll would catch
            // this shortly anyway; this just makes it feel instant.
            queryClient.invalidateQueries({ queryKey: ['torrents'] });
            return;
          }

          // Baseline against the last successful sync *before* flipping the
          // flag, so the clear effect above can tell a genuinely new fetch
          // apart from the stale timestamp already sitting there.
          recoveryBaselineRef.current = dataUpdatedAtRef.current;
          setIsRecoveringState(true);

          // Force full re-sync on foreground
          syncVersionRef.current++;
          ridRef.current = 0;
          await new Promise<void>((resolve) => {
            runAfterInteractions(() => {
              queryClient.invalidateQueries({ queryKey: ['torrents'] }).finally(() => resolve());
            });
          });
          // Deliberately not clearing the flag here — invalidateQueries
          // settles regardless of whether the refetch itself failed (e.g.
          // the qBittorrent session died while backgrounded). The baselined
          // clear effect above is what turns recovery off, once a fetch
          // newer than the pre-recovery baseline actually lands (either
          // this re-sync succeeding outright, or a later poll succeeding
          // after the reactive reconnect effect re-logs in) — and
          // isConnected flipping false (genuine disconnect) still falls
          // through to the normal not-connected screen regardless.
        }
      } else if (nextAppState === 'background') {
        lastActiveTime.current = Date.now();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription?.remove();
  }, [isConnected, queryClient]);

  const refresh = useCallback(async () => {
    if (!isConnected) return;
    syncVersionRef.current++;
    ridRef.current = 0;
    await queryClient.invalidateQueries({ queryKey: ['torrents'] });
  }, [isConnected, queryClient]);

  const sync = useCallback(async () => {
    if (!isConnected) return;
    await queryClient.invalidateQueries({ queryKey: ['torrents'] });
  }, [isConnected, queryClient]);

  const { torrents, categories, tags, serverState } =
    (isConnected ? syncData : undefined) ?? EMPTY_SYNC_STATE;
  const error = isRecoveringState ? null : syncError ? getErrorMessage(syncError) : null;

  // Memoized so a poll that changed nothing doesn't re-render every consumer.
  const value = useMemo<TorrentContextType>(
    () => ({
      torrents,
      categories,
      tags,
      serverState,
      isLoading: queryIsLoading,
      error,
      refresh,
      sync,
      isRecoveringFromBackground: isRecoveringState,
      initialLoadComplete,
    }),
    [
      torrents,
      categories,
      tags,
      serverState,
      queryIsLoading,
      error,
      refresh,
      sync,
      isRecoveringState,
      initialLoadComplete,
    ],
  );

  return <TorrentContext.Provider value={value}>{children}</TorrentContext.Provider>;
}

export function useTorrents() {
  const context = useContext(TorrentContext);
  if (context === undefined) {
    throw new Error('useTorrents must be used within a TorrentProvider');
  }
  return context;
}
