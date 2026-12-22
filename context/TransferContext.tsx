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
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { GlobalTransferInfo } from '@/types/api';
import { transferApi } from '@/services/api/transfer';
import { applicationApi } from '@/services/api/application';
import { useServer } from './ServerContext';
import { getErrorMessage } from '@/utils/error';
import { clogWarn } from '@/services/connectivity-log';
import { LONG_BACKGROUND_THRESHOLD_MS } from '@/constants/timing';
import { runAfterInteractions } from '@/utils/afterInteractions';

interface TransferContextType {
  transferInfo: GlobalTransferInfo | null;
  isLoading: boolean;
  error: string | null;
  isRecoveringFromBackground: boolean;
  refresh: () => Promise<void>;
  toggleAlternativeSpeedLimits: () => Promise<void>;
  setDownloadLimit: (limit: number) => Promise<void>;
  setUploadLimit: (limit: number) => Promise<void>;
  setAltDownloadLimit: (bytesLimit: number) => Promise<void>;
  setAltUploadLimit: (bytesLimit: number) => Promise<void>;
}

const TransferContext = createContext<TransferContextType | undefined>(undefined);

// app/preferences is the largest WebUI response and this poll only reads the
// two alt limits from it, so it's shared with the tab layout's preferences
// query and refetched at most every 30s instead of on every 3s tick. Writes
// below invalidate it.
const PREFERENCES_KEY = ['application', 'preferences'];
const PREFERENCES_STALE_MS = 30_000;

async function fetchTransferInfo(queryClient: QueryClient): Promise<GlobalTransferInfo> {
  const [info, altSpeedLimitsState, prefs] = await Promise.all([
    transferApi.getGlobalTransferInfo(),
    transferApi.getAlternativeSpeedLimitsState().catch(() => false),
    queryClient
      .fetchQuery({
        queryKey: PREFERENCES_KEY,
        queryFn: () => applicationApi.getPreferences(),
        staleTime: PREFERENCES_STALE_MS,
      })
      .catch(() => null),
  ]);
  // #334: a non-object body (empty, or text axios couldn't parse) used to be
  // spread into a truthy object with no fields, crashing the Transfer screen.
  // Keep the screen usable (missing fields render as "—") and log it.
  const isObject = !!info && typeof info === 'object' && !Array.isArray(info);
  if (!isObject) {
    clogWarn('TRANSFER', `Unexpected transfer/info response (${typeof info})`);
  }
  const safeInfo = (isObject ? info : {}) as GlobalTransferInfo;
  const serverPrefs = prefs as Record<string, unknown> | null;
  return {
    ...safeInfo,
    use_alt_speed_limits: altSpeedLimitsState,
    // qBittorrent's app/preferences endpoint stores alt_*_limit in bytes/s
    // (despite the WebUI API wiki claiming KiB/s). Verified empirically: setting
    // 1024 ends up as 1 KiB/s in qBT's WebUI, i.e. qBT divides by 1024 for display.
    alt_dl_limit:
      serverPrefs?.alt_dl_limit != null ? (serverPrefs.alt_dl_limit as number) : undefined,
    alt_up_limit:
      serverPrefs?.alt_up_limit != null ? (serverPrefs.alt_up_limit as number) : undefined,
  };
}

export function TransferProvider({ children }: { children: ReactNode }) {
  const { isConnected, isReconnecting } = useServer();
  const queryClient = useQueryClient();

  const appStateRef = useRef(AppState.currentState);
  const lastActiveTime = useRef(Date.now());
  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');
  const [isRecoveringState, setIsRecoveringState] = useState(false);

  const {
    data: transferData,
    isLoading: queryIsLoading,
    error: queryError,
    dataUpdatedAt,
  } = useQuery<GlobalTransferInfo>({
    queryKey: ['transfer'],
    queryFn: () => fetchTransferInfo(queryClient),
    refetchInterval: isAppActive ? 3000 : false,
    enabled: isConnected,
    // This poll already refetches every 3s — a query-level retry on top of
    // the client's own retry/backoff (services/api/client.ts) is how a dead
    // server turned into a ~2 minute hang instead of a bounded failure (#254).
    retry: 0,
  });

  // Clear the recovery state after each successful fetch
  useEffect(() => {
    if (dataUpdatedAt > 0) {
      setIsRecoveringState(false);
    }
  }, [dataUpdatedAt]);

  // Refresh right after an automatic re-login — see TorrentContext.tsx.
  const wasReconnectingRef = useRef(false);
  useEffect(() => {
    const wasReconnecting = wasReconnectingRef.current;
    wasReconnectingRef.current = isReconnecting;
    if (!wasReconnecting || isReconnecting || !isConnected) return;
    queryClient.invalidateQueries({ queryKey: ['transfer'] });
  }, [isReconnecting, isConnected, queryClient]);

  // Remove cached data when disconnected. Switching servers disconnects first,
  // so this also keeps one server's preferences (alt limits, RSS tab) from
  // being shown for the next one while they are still "fresh".
  useEffect(() => {
    if (!isConnected) {
      queryClient.removeQueries({ queryKey: ['transfer'] });
      queryClient.removeQueries({ queryKey: PREFERENCES_KEY });
    }
  }, [isConnected, queryClient]);

  // AppState handler: pause awareness in background, recover on foreground
  useEffect(() => {
    const handleAppStateChange = async (nextState: AppStateStatus) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      setIsAppActive(nextState === 'active');

      if (prevState === 'background' && nextState === 'active') {
        const backgroundedMs = Date.now() - lastActiveTime.current;
        lastActiveTime.current = Date.now();

        if (isConnected) {
          // Deliberately NOT eagerly reconnecting here (mirrors TorrentContext
          // and useSearchJob): checkAndReconnect always performs a fresh
          // login, and qBittorrent ties search jobs to session state — an
          // unnecessary re-login on foreground return orphans any in-progress
          // search. If the session actually died while backgrounded, the
          // torrents sync poll fails the same way and TorrentContext's
          // reactive reconnect effect recovers the shared session for this
          // query too — only when it's actually needed.

          if (backgroundedMs < LONG_BACKGROUND_THRESHOLD_MS) {
            // Quick app-switch — nudge an immediate refresh without blocking
            // on it or showing the recovery state. See TorrentContext.tsx.
            queryClient.invalidateQueries({ queryKey: ['transfer'] });
            return;
          }

          setIsRecoveringState(true);

          await new Promise<void>((resolve) => {
            runAfterInteractions(() => {
              queryClient.invalidateQueries({ queryKey: ['transfer'] }).finally(() => resolve());
            });
          });
          // Only clear the recovering flag once the re-sync actually
          // succeeded — see the matching comment in TorrentContext.tsx. A
          // failed refetch (e.g. session died while backgrounded) leaves it
          // set so the reactive reconnect effect in TorrentContext gets a
          // chance to re-login before any "not authenticated" error shows;
          // the "clear after successful fetch" effect above then turns it
          // off once a subsequent poll succeeds.
          if (queryClient.getQueryState(['transfer'])?.status !== 'error') {
            setIsRecoveringState(false);
          }
        }
      } else if (nextState === 'background') {
        lastActiveTime.current = Date.now();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription?.remove();
  }, [isConnected, queryClient]);

  const refresh = useCallback(async () => {
    if (!isConnected) return;
    await queryClient.invalidateQueries({ queryKey: ['transfer'] });
  }, [isConnected, queryClient]);

  // Mutations let a failure propagate to the caller, which reports it (a toast)
  // and only shows success once the server actually accepted the change. They
  // deliberately don't feed `error`: that drives the screen-level error state
  // and would swap the whole Transfer screen out over one rejected setting.
  const toggleAlternativeSpeedLimits = useCallback(async () => {
    if (!isConnected) return;
    await transferApi.toggleAlternativeSpeedLimits();
    await queryClient.invalidateQueries({ queryKey: ['transfer'] });
  }, [isConnected, queryClient]);

  const setDownloadLimit = useCallback(
    async (limit: number) => {
      if (!isConnected) return;
      await transferApi.setGlobalDownloadLimit(limit);
      await queryClient.invalidateQueries({ queryKey: ['transfer'] });
    },
    [isConnected, queryClient],
  );

  const setUploadLimit = useCallback(
    async (limit: number) => {
      if (!isConnected) return;
      await transferApi.setGlobalUploadLimit(limit);
      await queryClient.invalidateQueries({ queryKey: ['transfer'] });
    },
    [isConnected, queryClient],
  );

  // Alt limits use the pref keys alt_dl_limit / alt_up_limit (note: 'up', not 'ul';
  // confirmed against qBT 5.x server output) and are stored in bytes/s on the
  // app/preferences endpoint, despite the WebUI API wiki claiming KiB/s.
  // Mirrors the bytes/s contract of setDownloadLimit / setUploadLimit above.
  const setAltDownloadLimit = useCallback(
    async (bytesLimit: number) => {
      if (!isConnected) return;
      await applicationApi.setPreferences({ alt_dl_limit: bytesLimit });
      await queryClient.invalidateQueries({ queryKey: PREFERENCES_KEY });
      await queryClient.invalidateQueries({ queryKey: ['transfer'] });
    },
    [isConnected, queryClient],
  );

  const setAltUploadLimit = useCallback(
    async (bytesLimit: number) => {
      if (!isConnected) return;
      await applicationApi.setPreferences({ alt_up_limit: bytesLimit });
      await queryClient.invalidateQueries({ queryKey: PREFERENCES_KEY });
      await queryClient.invalidateQueries({ queryKey: ['transfer'] });
    },
    [isConnected, queryClient],
  );

  const transferInfo = isConnected ? (transferData ?? null) : null;
  const error = isRecoveringState ? null : queryError ? getErrorMessage(queryError) : null;

  const value = useMemo<TransferContextType>(
    () => ({
      transferInfo,
      isLoading: queryIsLoading,
      error,
      isRecoveringFromBackground: isRecoveringState,
      refresh,
      toggleAlternativeSpeedLimits,
      setDownloadLimit,
      setUploadLimit,
      setAltDownloadLimit,
      setAltUploadLimit,
    }),
    [
      transferInfo,
      queryIsLoading,
      error,
      isRecoveringState,
      refresh,
      toggleAlternativeSpeedLimits,
      setDownloadLimit,
      setUploadLimit,
      setAltDownloadLimit,
      setAltUploadLimit,
    ],
  );

  return <TransferContext.Provider value={value}>{children}</TransferContext.Provider>;
}

export function useTransfer() {
  const context = useContext(TransferContext);
  if (context === undefined) {
    throw new Error('useTransfer must be used within a TransferProvider');
  }
  return context;
}
