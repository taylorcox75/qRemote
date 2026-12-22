/**
 * transfer.tsx — Global transfer dashboard showing speed stats, limits, and session info.
 *
 * Key exports: TransferScreen (default)
 * Known issues: Some hardcoded English strings remain (Task 3.3 will add i18n coverage).
 */
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Switch,
  Modal,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useTransfer } from '@/context/TransferContext';
import { ServerManager } from '@/services/server-manager';
import { ServerConfig, ApplicationPreferences } from '@/types/api';
import { useServer } from '@/context/ServerContext';
import { useTorrents } from '@/context/TorrentContext';
import { useTheme } from '@/context/ThemeContext';
import { GlassSurface } from '@/components/GlassSurface';
import { useGlassTabScreenLayout } from '@/hooks/useGlassTabScreenLayout';
import { useReadableLayout } from '@/hooks/useReadableLayout';
import { useToast } from '@/context/ToastContext';
import { FocusAwareStatusBar } from '@/components/FocusAwareStatusBar';
import { torrentsApi } from '@/services/api/torrents';
import { applicationApi } from '@/services/api/application';
import { formatSize, formatSpeed, formatTime, kbToBytes, bytesToKb } from '@/utils/format';
import { parseSpeedLimitInput } from '@/utils/limit-input';
import {
  buildGlobalShareLimitPatch,
  rememberLimitValue,
  SUGGESTED_GLOBAL_MAX_RATIO,
  SUGGESTED_GLOBAL_MAX_SEEDING_MINUTES,
} from '@/utils/global-share-limits';
import { spacing } from '@/constants/spacing';
import { typography } from '@/constants/typography';
import { useSpeedTracker } from '@/hooks/useSpeedTracker';
import { SpeedGraph, computeSpeedGraphMax, niceGraphCeiling } from '@/components/SpeedGraph';
import { QuickConnectPanel } from '@/components/QuickConnectPanel';
import { InputModal } from '@/components/InputModal';
import { OptionPicker, OptionPickerItem } from '@/components/OptionPicker';
import { getErrorMessage, isSupersededConnectError } from '@/utils/error';
import { localizeErrorMessage } from '@/utils/localize-error';
import { haptics } from '@/utils/haptics';
import { useGracefulError } from '@/hooks/useGracefulError';

const GRAPH_HORIZONTAL_PADDING = spacing.lg * 2;
// The graph card adds its own horizontal padding, so the SVGs inside it are
// narrower than the card's outer width.
const GRAPH_CARD_PADDING = spacing.sm;

/**
 * Time since `since`, ticking once a second. Its own component so the clock
 * doesn't re-render the whole screen, and only runs while the tab is focused.
 * (The data poll can't drive it: the seconds would jump by 2-3 at a time.)
 */
function ConnectedDuration({ since }: { since: Date }) {
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const id = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(id);
    }, []),
  );
  return <>{formatTime(Math.max(1, Math.floor((now - since.getTime()) / 1000)))}</>;
}

export default function TransferScreen() {
  const { t } = useTranslation();
  const {
    transferInfo,
    isLoading,
    error,
    isRecoveringFromBackground: transferRecovering,
    refresh,
    toggleAlternativeSpeedLimits,
    setDownloadLimit,
    setUploadLimit,
    setAltDownloadLimit,
    setAltUploadLimit,
  } = useTransfer();
  const {
    isConnected,
    connectedAt,
    isLoading: serverIsLoading,
    connectToServer,
    currentServer,
  } = useServer();
  const serverId = currentServer?.id;
  const {
    torrents,
    serverState,
    sync: syncTorrents,
    isRecoveringFromBackground: torrentRecovering,
    initialLoadComplete,
  } = useTorrents();
  const isRecoveringFromBackground = transferRecovering || torrentRecovering;
  const { graceError, isPendingError } = useGracefulError(error);
  const { colors, isDark } = useTheme();
  // No header here: only the floating glass tab bar's inset applies.
  const glassLayout = useGlassTabScreenLayout({ floatingHeader: false });
  // Side safe-area insets (iPhone Duo status island / side tab bar) and the
  // readable column on wide windows. The graph is sized from the live content
  // width, so it follows a fold / unfold; on a regular iPhone in portrait this
  // is the window width, as before.
  const readable = useReadableLayout();
  const graphWidth = readable.contentWidth - GRAPH_HORIZONTAL_PADDING;
  // Two-column dashboard once the content column is wide enough for two cards.
  const dashboard = readable.contentWidth >= DASHBOARD_MIN_WIDTH;
  // Explicit widths: flex could let a wide child in one column squeeze the other.
  const dashboardColumnWidth = (readable.contentWidth - spacing.lg) / 2;
  const innerGraphWidth = graphWidth - GRAPH_CARD_PADDING * 2;
  const { showToast } = useToast();
  const router = useRouter();

  // Quick-connect state
  const [savedServers, setSavedServers] = useState<ServerConfig[]>([]);
  const [serversLoaded, setServersLoaded] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectErrors, setConnectErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isConnected) {
      setServersLoaded(false);
      ServerManager.getServers()
        .then((s) => {
          setSavedServers(s);
          setServersLoaded(true);
        })
        .catch(() => {
          setSavedServers([]);
          setServersLoaded(true);
        });
    }
  }, [isConnected]);

  const handleQuickConnect = useCallback(
    async (server: ServerConfig) => {
      setConnectingId(server.id);
      setConnectErrors((prev) => {
        const next = { ...prev };
        delete next[server.id];
        return next;
      });
      try {
        // connectToServer resolves false (rather than throwing) when qBittorrent
        // answers the login with "Fails." — i.e. bad credentials. Without this
        // branch the most common failure of all produces no feedback at all.
        const connected = await connectToServer(server);
        if (!connected) {
          setConnectErrors((prev) => ({ ...prev, [server.id]: t('errors.checkCredentials') }));
        }
      } catch (err: unknown) {
        if (isSupersededConnectError(err)) return; // a newer connect/disconnect took over
        setConnectErrors((prev) => ({
          ...prev,
          [server.id]: localizeErrorMessage(getErrorMessage(err), t),
        }));
      } finally {
        setConnectingId(null);
      }
    },
    [connectToServer, t],
  );

  const [settingLimit, setSettingLimit] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [infoTooltip, setInfoTooltip] = useState<'connectedFor' | 'externalIp' | null>(null);

  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Global seeding limits (server preferences)
  const [ratioLimitEnabled, setRatioLimitEnabled] = useState(false);
  // Last known non-negative value of each limit, or null when none is known.
  // A disabled limit reads back from the server as -1, so these deliberately
  // survive a disable — switching back on restores the value instead of
  // sending a missing (→ 0) one. See utils/global-share-limits.ts.
  const [maxRatio, setMaxRatio] = useState<number | null>(null);
  const [seedingTimeLimitEnabled, setSeedingTimeLimitEnabled] = useState(false);
  const [maxSeedingTime, setMaxSeedingTime] = useState<number | null>(null);
  const [maxRatioAct, setMaxRatioAct] = useState(0);
  const [maxRatioModalVisible, setMaxRatioModalVisible] = useState(false);
  const [maxSeedingTimeModalVisible, setMaxSeedingTimeModalVisible] = useState(false);
  const [maxRatioActPickerVisible, setMaxRatioActPickerVisible] = useState(false);

  // The remembered ratio / seeding-time values belong to one server: forget
  // them when the connected server changes, or switching B's limit on would
  // silently apply A's value instead of prompting for one.
  const serverIdRef = useRef(serverId);
  serverIdRef.current = serverId;
  useEffect(() => {
    setMaxRatio(null);
    setMaxSeedingTime(null);
  }, [serverId]);

  const loadSeedingLimits = useCallback(async () => {
    const requestedFor = serverIdRef.current;
    try {
      const prefs = (await applicationApi.getPreferences()) as ApplicationPreferences;
      // A reply from the previous server must not repopulate its values.
      if (serverIdRef.current !== requestedFor) return;
      setRatioLimitEnabled(!!prefs.max_ratio_enabled);
      setMaxRatio((prev) => rememberLimitValue(prefs.max_ratio, prev));
      setSeedingTimeLimitEnabled(!!prefs.max_seeding_time_enabled);
      setMaxSeedingTime((prev) => rememberLimitValue(prefs.max_seeding_time, prev));
      setMaxRatioAct(typeof prefs.max_ratio_act === 'number' ? prefs.max_ratio_act : 0);
    } catch {
      // Not connected / failed to load — leave previous state
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Reloads when the connected server changes while this screen is focused.
      if (isConnected && serverId) {
        loadSeedingLimits();
      }
    }, [isConnected, serverId, loadSeedingLimits]),
  );

  const setSeedingLimitPreference = async (
    patch: Partial<ApplicationPreferences>,
    applyLocally: () => void,
    rollback: () => void,
  ) => {
    applyLocally();
    try {
      await applicationApi.setPreferences(patch);
      showToast(t('toast.serverSettingUpdated'), 'success');
    } catch {
      rollback();
      showToast(t('errors.failedToUpdateServerSetting'), 'error');
      return;
    }
    // Show what the server actually stored rather than trusting local state.
    loadSeedingLimits();
  };

  // Ratio / seeding-time limits: the enabled flag and the value are always
  // sent together (buildGlobalShareLimitPatch explains why).
  const applyRatioLimit = (enabled: boolean, value: number | null) => {
    const prevEnabled = ratioLimitEnabled;
    const prevValue = maxRatio;
    setSeedingLimitPreference(
      buildGlobalShareLimitPatch('ratio', enabled, value ?? -1),
      () => {
        setRatioLimitEnabled(enabled);
        if (value !== null) setMaxRatio(value);
      },
      () => {
        setRatioLimitEnabled(prevEnabled);
        setMaxRatio(prevValue);
      },
    );
  };

  const applySeedingTimeLimit = (enabled: boolean, value: number | null) => {
    const prevEnabled = seedingTimeLimitEnabled;
    const prevValue = maxSeedingTime;
    const rounded = value === null ? null : Math.round(value);
    setSeedingLimitPreference(
      buildGlobalShareLimitPatch('seedingTime', enabled, rounded ?? -1),
      () => {
        setSeedingTimeLimitEnabled(enabled);
        if (rounded !== null) setMaxSeedingTime(rounded);
      },
      () => {
        setSeedingTimeLimitEnabled(prevEnabled);
        setMaxSeedingTime(prevValue);
      },
    );
  };

  // Switching a limit on restores its last known value; with none known it
  // opens the value prompt instead, and nothing is sent unless confirmed.
  const handleRatioSwitch = (value: boolean) => {
    if (value && maxRatio === null) {
      setMaxRatioModalVisible(true);
      return;
    }
    applyRatioLimit(value, value ? maxRatio : null);
  };

  const handleSeedingTimeSwitch = (value: boolean) => {
    if (value && maxSeedingTime === null) {
      setMaxSeedingTimeModalVisible(true);
      return;
    }
    applySeedingTimeLimit(value, value ? maxSeedingTime : null);
  };

  // An empty field is rejected here (it would parse as 0, a limit every
  // completed torrent meets at once); "Unlimited" is the way to turn it off.
  const validateShareLimitInput = (value: string) =>
    value.trim() === '' || parseSpeedLimitInput(value) === null ? t('errors.validNumber') : null;

  const maxRatioActOptions: OptionPickerItem[] = [
    { label: t('screens.transfer.actionPause'), value: '0' },
    { label: t('screens.transfer.actionRemove'), value: '1' },
  ];

  // Custom limit modal state
  const [limitModalVisible, setLimitModalVisible] = useState(false);
  const [limitType, setLimitType] = useState<
    'download' | 'upload' | 'altDownload' | 'altUpload' | null
  >(null);
  const [limitInput, setLimitInput] = useState('');

  // Speed tracking
  const { speedData, addSpeedData } = useSpeedTracker(isConnected && !!transferInfo);

  useEffect(() => {
    if (transferInfo && isConnected) {
      addSpeedData(transferInfo.dl_info_speed || 0, transferInfo.up_info_speed || 0);
    }
    // Deliberately depends on the individual speed fields, not the whole
    // transferInfo object — that object is a new reference on every poll
    // tick even when speeds haven't changed, which would sample every tick
    // instead of only on an actual speed change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transferInfo?.dl_info_speed, transferInfo?.up_info_speed, isConnected, addSpeedData]);

  const downloadGraphData = useMemo(
    () => speedData.map((point) => point.downloadSpeed),
    [speedData],
  );
  const uploadGraphData = useMemo(() => speedData.map((point) => point.uploadSpeed), [speedData]);

  // Both lines share one scale (matches qBittorrent's own WebUI chart), rounded
  // up to a clean number so the top edge reads as "50 MiB/s", not "47.3 MiB/s".
  const graphMax = useMemo(() => {
    const rawMax = Math.max(
      computeSpeedGraphMax(
        downloadGraphData,
        transferInfo && transferInfo.dl_rate_limit > 0 ? transferInfo.dl_rate_limit : undefined,
      ),
      computeSpeedGraphMax(
        uploadGraphData,
        transferInfo && transferInfo.up_rate_limit > 0 ? transferInfo.up_rate_limit : undefined,
      ),
    );
    return niceGraphCeiling(rawMax);
  }, [downloadGraphData, uploadGraphData, transferInfo]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refresh(), syncTorrents()]);
    setRefreshing(false);
  }, [refresh, syncTorrents]);

  // --- Action handlers (preserved) ---

  const handlePauseAll = async () => {
    setActionLoading('pause');
    try {
      await torrentsApi.pauseTorrents(['all']);
      await syncTorrents();
      showToast(t('screens.transfer.allPaused'), 'success');
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleResumeAll = async () => {
    setActionLoading('resume');
    try {
      await torrentsApi.resumeTorrents(['all']);
      await syncTorrents();
      showToast(t('screens.transfer.allResumed'), 'success');
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleForceStartAll = async () => {
    setActionLoading('forceStart');
    try {
      await torrentsApi.setForceStart(['all'], true);
      await syncTorrents();
      showToast(t('screens.transfer.forceStartEnabled'), 'success');
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handlePauseAllDownloads = async () => {
    setActionLoading('pauseDL');
    try {
      const downloadingHashes = torrents
        .filter((t) => t.state === 'downloading' || t.state === 'forcedDL' || t.state === 'metaDL')
        .map((t) => t.hash);
      if (downloadingHashes.length === 0) {
        showToast(t('screens.transfer.noDlTorrents'), 'info');
        setActionLoading(null);
        return;
      }
      await torrentsApi.pauseTorrents(downloadingHashes);
      await syncTorrents();
      showToast(t('screens.transfer.pausedDl', { count: downloadingHashes.length }), 'success');
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handlePauseAllUploads = async () => {
    setActionLoading('pauseUL');
    try {
      const uploadingHashes = torrents
        .filter((t) => t.state === 'uploading' || t.state === 'forcedUP' || t.state === 'stalledUP')
        .map((t) => t.hash);
      if (uploadingHashes.length === 0) {
        showToast(t('screens.transfer.noUlTorrents'), 'info');
        setActionLoading(null);
        return;
      }
      await torrentsApi.pauseTorrents(uploadingHashes);
      await syncTorrents();
      showToast(t('screens.transfer.pausedUl', { count: uploadingHashes.length }), 'success');
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleToggleAltSpeed = async () => {
    haptics.medium();
    setActionLoading('altSpeed');
    try {
      await toggleAlternativeSpeedLimits();
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const openLimitModal = (type: 'download' | 'upload') => {
    const currentLimit =
      type === 'download' ? transferInfo?.dl_rate_limit : transferInfo?.up_rate_limit;
    setLimitType(type);
    setLimitInput(currentLimit && currentLimit > 0 ? String(bytesToKb(currentLimit)) : '');
    setLimitModalVisible(true);
  };

  const handleLimitSubmit = async () => {
    if (!limitType) return;
    const limit = parseFloat(limitInput);
    if (isNaN(limit) || limit < 0) {
      showToast(t('errors.validNumber'), 'error');
      return;
    }
    try {
      setSettingLimit(true);
      setLimitModalVisible(false);
      if (limitType === 'altDownload') {
        // Alt limits accept bytes/s on the qBT preferences endpoint, so convert
        // the KiB/s user input the same way regular limits do.
        await setAltDownloadLimit(kbToBytes(Math.round(limit)));
        showToast(
          limit === 0
            ? t('screens.transfer.altDownloadLimitRemoved')
            : t('screens.transfer.altDownloadLimitSet', { value: Math.round(limit) }),
          'success',
        );
      } else if (limitType === 'altUpload') {
        await setAltUploadLimit(kbToBytes(Math.round(limit)));
        showToast(
          limit === 0
            ? t('screens.transfer.altUploadLimitRemoved')
            : t('screens.transfer.altUploadLimitSet', { value: Math.round(limit) }),
          'success',
        );
      } else {
        const limitInBytes = kbToBytes(limit);
        if (limitType === 'download') {
          await setDownloadLimit(limitInBytes);
          showToast(
            limit === 0
              ? t('screens.transfer.downloadLimitRemoved')
              : t('screens.transfer.downloadLimitSet', { value: Math.round(limit) }),
            'success',
          );
        } else {
          await setUploadLimit(limitInBytes);
          showToast(
            limit === 0
              ? t('screens.transfer.uploadLimitRemoved')
              : t('screens.transfer.uploadLimitSet', { value: Math.round(limit) }),
            'success',
          );
        }
      }
      setLimitInput('');
      setLimitType(null);
    } catch (err: unknown) {
      showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
    } finally {
      setSettingLimit(false);
    }
  };

  const getConnectionStatusColor = (status: string) => {
    switch (status) {
      case 'connected':
        return colors.success;
      case 'firewalled':
        return colors.warning;
      case 'disconnected':
        return colors.error;
      default:
        return colors.textSecondary;
    }
  };

  const diskSpaceInfo = serverState ? { free: serverState.free_space_on_disk || 0 } : null;
  const externalIp =
    serverState?.last_external_address_v4 || serverState?.last_external_address_v6 || null;

  // --- Early returns for disconnected / loading / error states ---

  // Show the quick-connect screen whenever there is no live connection.
  // currentServer intentionally survives a disconnect (for one-tap
  // reconnect), so it must NOT gate this screen.
  if (!isConnected && !serverIsLoading) {
    return (
      <QuickConnectPanel
        savedServers={savedServers}
        serversLoaded={serversLoaded}
        connectingId={connectingId}
        connectErrors={connectErrors}
        onConnect={handleQuickConnect}
        onAddServer={() => router.push('/server/add')}
      />
    );
  }

  // Show the loading spinner during initial launch, during background
  // recovery, or while a fresh error is still within its grace window —
  // most poll failures self-heal within a couple of seconds and shouldn't
  // flash a hard error. Stats already on screen stay there meanwhile.
  if (
    (!initialLoadComplete && (serverIsLoading || !isConnected || isLoading)) ||
    (initialLoadComplete && !transferInfo && (isRecoveringFromBackground || isPendingError))
  ) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
          {t('common.loading')}
        </Text>
      </View>
    );
  }

  if (graceError && initialLoadComplete) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <Ionicons name="alert-circle-outline" size={56} color={colors.error} />
        <Text style={[styles.errorTitle, { color: colors.error }]}>{graceError}</Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={refresh}
        >
          <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!transferInfo && isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!transferInfo) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <Text style={[styles.errorTitle, { color: colors.text }]}>
          {t('screens.transfer.noTransferInfo')}
        </Text>
      </View>
    );
  }

  const isAltSpeedEnabled = transferInfo.use_alt_speed_limits ?? false;

  const getDisplayLimit = (regularLimit: number, altLimit: number | undefined) => {
    // When alt speed is active, show the configured alt limit; fall back to the active
    // rate limit (which equals the alt limit when alt mode is on, so the display is always
    // correct even when the preferences fetch fails).
    const limit = isAltSpeedEnabled ? (altLimit ?? regularLimit) : regularLimit;
    return limit > 0 ? formatSpeed(limit) : t('common.unlimited');
  };

  const getLimitModalTitle = () => {
    switch (limitType) {
      case 'download':
        return t('screens.transfer.downloadLimit');
      case 'upload':
        return t('screens.transfer.uploadLimit');
      case 'altDownload':
        return t('screens.transfer.altDownloadLimit');
      case 'altUpload':
        return t('screens.transfer.altUploadLimit');
      default:
        return '';
    }
  };

  const openAltLimitModal = (type: 'altDownload' | 'altUpload') => {
    const currentBytes =
      type === 'altDownload' ? transferInfo.alt_dl_limit : transferInfo.alt_up_limit;
    setLimitType(type);
    setLimitInput(
      currentBytes != null && currentBytes > 0 ? String(Math.round(bytesToKb(currentBytes))) : '',
    );
    setLimitModalVisible(true);
  };

  return (
    <>
      <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Custom limit modal */}
        <Modal
          visible={limitModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setLimitModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <GlassSurface style={[styles.modalContent, { backgroundColor: colors.surface }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {getLimitModalTitle()}
              </Text>
              <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                {t('screens.transfer.limitModalSubtitle')}
              </Text>
              <TextInput
                style={[
                  styles.modalInput,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.surfaceOutline,
                    color: colors.text,
                  },
                ]}
                placeholder={t('placeholders.enterKbs')}
                placeholderTextColor={colors.textSecondary}
                value={limitInput}
                onChangeText={setLimitInput}
                keyboardType="numeric"
                autoFocus
              />
              {limitInput && parseFloat(limitInput) > 0 && (
                <Text style={[styles.modalEquivalent, { color: colors.primary }]}>
                  = {formatSpeed(kbToBytes(parseFloat(limitInput)))}
                </Text>
              )}
              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalButton, { backgroundColor: colors.background }]}
                  onPress={() => setLimitModalVisible(false)}
                >
                  <Text style={[styles.modalButtonLabel, { color: colors.text }]}>
                    {t('common.cancel')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, { backgroundColor: colors.primary }]}
                  onPress={handleLimitSubmit}
                >
                  <Text style={[styles.modalButtonLabel, { color: '#FFFFFF' }]}>
                    {t('screens.transfer.set')}
                  </Text>
                </TouchableOpacity>
              </View>
            </GlassSurface>
          </View>
        </Modal>

        <InputModal
          visible={maxRatioModalVisible}
          title={t('screens.transfer.maxRatio')}
          defaultValue={(maxRatio ?? SUGGESTED_GLOBAL_MAX_RATIO).toFixed(2)}
          keyboardType="numeric"
          validate={validateShareLimitInput}
          presets={[
            {
              label: t('common.unlimited'),
              value: '',
              // "Unlimited" for a global limit means turning the limit off
              // entirely — there's no sentinel number for it like per-torrent
              // limits have.
              action: () => {
                setMaxRatioModalVisible(false);
                applyRatioLimit(false, null);
              },
            },
          ]}
          onCancel={() => setMaxRatioModalVisible(false)}
          onConfirm={(value) => {
            const parsed = validateShareLimitInput(value) ? null : parseSpeedLimitInput(value);
            if (parsed === null) {
              showToast(t('errors.validNumber'), 'error');
              return;
            }
            setMaxRatioModalVisible(false);
            applyRatioLimit(true, parsed);
          }}
        />

        <InputModal
          visible={maxSeedingTimeModalVisible}
          title={t('screens.transfer.maxSeedingTime')}
          defaultValue={String(maxSeedingTime ?? SUGGESTED_GLOBAL_MAX_SEEDING_MINUTES)}
          keyboardType="numeric"
          validate={validateShareLimitInput}
          presets={[
            {
              label: t('common.unlimited'),
              value: '',
              action: () => {
                setMaxSeedingTimeModalVisible(false);
                applySeedingTimeLimit(false, null);
              },
            },
          ]}
          onCancel={() => setMaxSeedingTimeModalVisible(false)}
          onConfirm={(value) => {
            const parsed = validateShareLimitInput(value) ? null : parseSpeedLimitInput(value);
            if (parsed === null) {
              showToast(t('errors.validNumber'), 'error');
              return;
            }
            setMaxSeedingTimeModalVisible(false);
            applySeedingTimeLimit(true, parsed);
          }}
        />

        <OptionPicker
          visible={maxRatioActPickerVisible}
          title={t('screens.transfer.whenLimitReached')}
          options={maxRatioActOptions}
          selectedValue={String(maxRatioAct)}
          onSelect={(value) => {
            const act = Number(value);
            const prev = maxRatioAct;
            setMaxRatioActPickerVisible(false);
            setSeedingLimitPreference(
              { max_ratio_act: act },
              () => setMaxRatioAct(act),
              () => setMaxRatioAct(prev),
            );
          }}
          onClose={() => setMaxRatioActPickerVisible(false)}
        />

        <Modal
          visible={infoTooltip !== null}
          transparent
          animationType="fade"
          onRequestClose={() => setInfoTooltip(null)}
        >
          <TouchableOpacity
            style={styles.tooltipOverlay}
            activeOpacity={1}
            onPress={() => setInfoTooltip(null)}
          >
            <GlassSurface style={[styles.tooltipContainer, { backgroundColor: colors.surface }]}>
              <View style={styles.tooltipHeader}>
                <Ionicons name="information-circle-outline" size={24} color={colors.primary} />
                <Text style={[styles.tooltipTitle, { color: colors.text }]}>
                  {infoTooltip &&
                    t(
                      infoTooltip === 'connectedFor'
                        ? 'screens.transfer.connectedFor'
                        : 'screens.transfer.externalIp',
                    )}
                </Text>
              </View>
              <Text style={[styles.tooltipText, { color: colors.text }]}>
                {infoTooltip &&
                  t(
                    infoTooltip === 'connectedFor'
                      ? 'screens.transfer.connectedForTooltip'
                      : 'screens.transfer.externalIpTooltip',
                  )}
              </Text>
              <TouchableOpacity
                style={[styles.tooltipButton, { backgroundColor: colors.primary }]}
                onPress={() => setInfoTooltip(null)}
              >
                <Text style={styles.tooltipButtonText}>{t('server.gotIt')}</Text>
              </TouchableOpacity>
            </GlassSurface>
          </TouchableOpacity>
        </Modal>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={glassLayout.contentStyle(styles.scrollContent)}
          refreshControl={
            <RefreshControl
              progressViewOffset={glassLayout.topInset}
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
            />
          }
          scrollIndicatorInsets={glassLayout.scrollIndicatorInsets}
        >
          {/* ========== HERO SECTION ========== */}
          <View style={styles.heroSection}>
            <View style={styles.heroSpeedRow}>
              <View style={styles.heroSpeedItem}>
                <Ionicons name="arrow-down" size={20} color={colors.primary} />
                <Text
                  style={[styles.heroSpeedValue, { color: colors.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {formatSpeed(transferInfo.dl_info_speed)}
                </Text>
              </View>
              <View style={styles.heroSpeedItem}>
                <Ionicons name="arrow-up" size={20} color={colors.success} />
                <Text
                  style={[styles.heroSpeedValue, { color: colors.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {formatSpeed(transferInfo.up_info_speed)}
                </Text>
              </View>
            </View>
            <GlassSurface
              glass={false}
              style={[styles.heroGraphCard, { backgroundColor: colors.surface, width: graphWidth }]}
            >
              <View style={[styles.heroGraphContainer, { width: innerGraphWidth }]}>
                <View style={styles.heroGraphOverlay}>
                  <SpeedGraph
                    data={downloadGraphData}
                    color={colors.primary}
                    width={innerGraphWidth}
                    height={80}
                    maxValue={graphMax}
                  />
                </View>
                <View style={styles.heroGraphOverlay}>
                  <SpeedGraph
                    data={uploadGraphData}
                    color={colors.success}
                    width={innerGraphWidth}
                    height={80}
                    maxValue={graphMax}
                  />
                </View>
              </View>
              <Text style={[styles.graphScaleCaption, { color: colors.textSecondary }]}>
                {t('screens.transfer.graphScale', { value: formatSpeed(graphMax) })}
              </Text>
            </GlassSurface>
          </View>

          {/* Wide windows (iPhone Duo unfolded, iPad): limits and actions on the
              left, session and connection stats on the right. The same Views
              wrap them when narrow, so nothing remounts on fold / unfold. */}
          <View style={dashboard && styles.dashboardColumns}>
            <View style={dashboard && { width: dashboardColumnWidth }}>
              {/* ========== SPEED LIMITS ========== */}
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.transfer.speedLimits')}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  <TouchableOpacity
                    style={styles.row}
                    onPress={() => openLimitModal('download')}
                    disabled={settingLimit || isAltSpeedEnabled}
                  >
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.downloadLimit')}
                    </Text>
                    <View style={styles.rowTrailing}>
                      {isAltSpeedEnabled && (
                        <Text style={[styles.altBadge, { color: colors.primary }]}>ALT</Text>
                      )}
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {getDisplayLimit(transferInfo.dl_rate_limit, transferInfo.alt_dl_limit)}
                      </Text>
                      <Ionicons
                        name="pencil"
                        size={14}
                        color={isAltSpeedEnabled ? colors.surfaceOutline : colors.textSecondary}
                      />
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <TouchableOpacity
                    style={styles.row}
                    onPress={() => openLimitModal('upload')}
                    disabled={settingLimit || isAltSpeedEnabled}
                  >
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.uploadLimit')}
                    </Text>
                    <View style={styles.rowTrailing}>
                      {isAltSpeedEnabled && (
                        <Text style={[styles.altBadge, { color: colors.primary }]}>ALT</Text>
                      )}
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {getDisplayLimit(transferInfo.up_rate_limit, transferInfo.alt_up_limit)}
                      </Text>
                      <Ionicons
                        name="pencil"
                        size={14}
                        color={isAltSpeedEnabled ? colors.surfaceOutline : colors.textSecondary}
                      />
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  {/* Alt Download Limit — always editable */}
                  <TouchableOpacity
                    style={styles.row}
                    onPress={() => openAltLimitModal('altDownload')}
                    disabled={settingLimit}
                  >
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.altDownloadLimit')}
                    </Text>
                    <View style={styles.rowTrailing}>
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {transferInfo.alt_dl_limit != null && transferInfo.alt_dl_limit > 0
                          ? formatSpeed(transferInfo.alt_dl_limit)
                          : t('common.unlimited')}
                      </Text>
                      <Ionicons name="pencil" size={14} color={colors.textSecondary} />
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  {/* Alt Upload Limit — always editable */}
                  <TouchableOpacity
                    style={styles.row}
                    onPress={() => openAltLimitModal('altUpload')}
                    disabled={settingLimit}
                  >
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.altUploadLimit')}
                    </Text>
                    <View style={styles.rowTrailing}>
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {transferInfo.alt_up_limit != null && transferInfo.alt_up_limit > 0
                          ? formatSpeed(transferInfo.alt_up_limit)
                          : t('common.unlimited')}
                      </Text>
                      <Ionicons name="pencil" size={14} color={colors.textSecondary} />
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <View style={styles.row}>
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.alternativeSpeeds')}
                    </Text>
                    <View style={styles.switchHost}>
                      <Switch
                        value={isAltSpeedEnabled}
                        onValueChange={handleToggleAltSpeed}
                        disabled={actionLoading === 'altSpeed'}
                        trackColor={{ false: colors.surfaceOutline, true: colors.primary }}
                      />
                    </View>
                  </View>
                </GlassSurface>
              </View>

              {/* ========== SEEDING LIMITS ========== */}
              {isConnected && (
                <View style={styles.section}>
                  <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                    {t('screens.transfer.seedingLimits')}
                  </Text>
                  <GlassSurface
                    glass={false}
                    style={[styles.card, { backgroundColor: colors.surface }]}
                  >
                    <View style={styles.row}>
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.ratioLimitEnabled')}
                      </Text>
                      <View style={styles.switchHost}>
                        <Switch
                          value={ratioLimitEnabled}
                          onValueChange={handleRatioSwitch}
                          trackColor={{ false: colors.surfaceOutline, true: colors.primary }}
                        />
                      </View>
                    </View>

                    {ratioLimitEnabled && (
                      <>
                        <View
                          style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                        />
                        <TouchableOpacity
                          style={styles.row}
                          onPress={() => setMaxRatioModalVisible(true)}
                        >
                          <Text style={[styles.rowLabel, { color: colors.text }]}>
                            {t('screens.transfer.maxRatio')}
                          </Text>
                          <View style={styles.rowTrailing}>
                            <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                              {(maxRatio ?? 0).toFixed(2)}
                            </Text>
                            <Ionicons name="pencil" size={14} color={colors.textSecondary} />
                          </View>
                        </TouchableOpacity>
                      </>
                    )}

                    <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                    <View style={styles.row}>
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.seedingTimeLimitEnabled')}
                      </Text>
                      <View style={styles.switchHost}>
                        <Switch
                          value={seedingTimeLimitEnabled}
                          onValueChange={handleSeedingTimeSwitch}
                          trackColor={{ false: colors.surfaceOutline, true: colors.primary }}
                        />
                      </View>
                    </View>

                    {seedingTimeLimitEnabled && (
                      <>
                        <View
                          style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                        />
                        <TouchableOpacity
                          style={styles.row}
                          onPress={() => setMaxSeedingTimeModalVisible(true)}
                        >
                          <Text style={[styles.rowLabel, { color: colors.text }]}>
                            {t('screens.transfer.maxSeedingTime')}
                          </Text>
                          <View style={styles.rowTrailing}>
                            <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                              {formatTime((maxSeedingTime ?? 0) * 60)}
                            </Text>
                            <Ionicons name="pencil" size={14} color={colors.textSecondary} />
                          </View>
                        </TouchableOpacity>
                      </>
                    )}

                    {(ratioLimitEnabled || seedingTimeLimitEnabled) && (
                      <>
                        <View
                          style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                        />
                        <TouchableOpacity
                          style={styles.row}
                          onPress={() => setMaxRatioActPickerVisible(true)}
                        >
                          <Text style={[styles.rowLabel, { color: colors.text }]}>
                            {t('screens.transfer.whenLimitReached')}
                          </Text>
                          <View style={styles.rowTrailing}>
                            <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                              {maxRatioActOptions.find((opt) => opt.value === String(maxRatioAct))
                                ?.label ?? maxRatioActOptions[0].label}
                            </Text>
                            <Ionicons name="pencil" size={14} color={colors.textSecondary} />
                          </View>
                        </TouchableOpacity>
                      </>
                    )}
                  </GlassSurface>
                </View>
              )}

              {/* ========== ACTIONS ========== */}
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.transfer.actions')}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  <TouchableOpacity
                    style={styles.row}
                    onPress={handleResumeAll}
                    disabled={actionLoading !== null}
                  >
                    <View style={styles.rowLeading}>
                      {actionLoading === 'resume' ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons name="play" size={20} color={colors.primary} />
                      )}
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.resumeAll')}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <TouchableOpacity
                    style={styles.row}
                    onPress={handlePauseAll}
                    disabled={actionLoading !== null}
                  >
                    <View style={styles.rowLeading}>
                      {actionLoading === 'pause' ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons name="pause" size={20} color={colors.primary} />
                      )}
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.pauseAll')}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <TouchableOpacity
                    style={styles.row}
                    onPress={handlePauseAllDownloads}
                    disabled={actionLoading !== null}
                  >
                    <View style={styles.rowLeading}>
                      {actionLoading === 'pauseDL' ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons name="arrow-down" size={20} color={colors.primary} />
                      )}
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.pauseDownloads')}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <TouchableOpacity
                    style={styles.row}
                    onPress={handlePauseAllUploads}
                    disabled={actionLoading !== null}
                  >
                    <View style={styles.rowLeading}>
                      {actionLoading === 'pauseUL' ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons name="arrow-up" size={20} color={colors.primary} />
                      )}
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.pauseUploads')}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <TouchableOpacity
                    style={styles.row}
                    onPress={handleForceStartAll}
                    disabled={actionLoading !== null}
                  >
                    <View style={styles.rowLeading}>
                      {actionLoading === 'forceStart' ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons name="flash" size={20} color={colors.primary} />
                      )}
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.forceStartAll')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </GlassSurface>
              </View>
            </View>
            <View style={dashboard && { width: dashboardColumnWidth }}>
              {/* ========== THIS SESSION ========== */}
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.transfer.thisSession')}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  <View style={styles.row}>
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.downloaded')}
                    </Text>
                    <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                      {formatSize(transferInfo.dl_info_data)}
                    </Text>
                  </View>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <View style={styles.row}>
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.uploaded')}
                    </Text>
                    <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                      {formatSize(transferInfo.up_info_data)}
                    </Text>
                  </View>

                  {connectedAt && (
                    <>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                      <View style={styles.row}>
                        <Text style={[styles.rowLabel, { color: colors.text }]}>
                          {t('screens.transfer.connectedFor')}
                        </Text>
                        <View style={styles.valueWithInfo}>
                          <TouchableOpacity
                            onPress={() => setInfoTooltip('connectedFor')}
                            accessibilityLabel={t('common.moreInfo')}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Ionicons
                              name="information-circle-outline"
                              size={16}
                              color={colors.textSecondary}
                            />
                          </TouchableOpacity>
                          <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                            <ConnectedDuration since={connectedAt} />
                          </Text>
                        </View>
                      </View>
                    </>
                  )}
                </GlassSurface>
              </View>

              {/* ========== ALL TIME ========== */}
              {serverState && (
                <View style={styles.section}>
                  <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                    {t('screens.transfer.allTime')}
                  </Text>
                  <GlassSurface
                    glass={false}
                    style={[styles.card, { backgroundColor: colors.surface }]}
                  >
                    <View style={styles.row}>
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.downloaded')}
                      </Text>
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {formatSize(serverState.alltime_dl || 0)}
                      </Text>
                    </View>

                    <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                    <View style={styles.row}>
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.uploaded')}
                      </Text>
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {formatSize(serverState.alltime_ul || 0)}
                      </Text>
                    </View>

                    <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                    <View style={styles.row}>
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.globalRatio')}
                      </Text>
                      <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                        {serverState.global_ratio || '0.00'}
                      </Text>
                    </View>
                  </GlassSurface>
                </View>
              )}

              {/* ========== CONNECTION ========== */}
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.transfer.connection')}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  <View style={styles.row}>
                    <View style={styles.rowLeading}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor: getConnectionStatusColor(
                              transferInfo.connection_status,
                            ),
                          },
                        ]}
                      />
                      <Text style={[styles.rowLabel, { color: colors.text }]}>
                        {t('screens.transfer.status')}
                      </Text>
                    </View>
                    <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                      {transferInfo.connection_status
                        ? transferInfo.connection_status.charAt(0).toUpperCase() +
                          transferInfo.connection_status.slice(1)
                        : '—'}
                    </Text>
                  </View>

                  <View style={[styles.separator, { backgroundColor: colors.surfaceOutline }]} />

                  <View style={styles.row}>
                    <Text style={[styles.rowLabel, { color: colors.text }]}>
                      {t('screens.transfer.dhtNodes')}
                    </Text>
                    <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                      {transferInfo.dht_nodes?.toLocaleString() ?? '—'}
                    </Text>
                  </View>

                  {serverState && (
                    <>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                      <View style={styles.row}>
                        <Text style={[styles.rowLabel, { color: colors.text }]}>
                          {t('screens.transfer.peers')}
                        </Text>
                        <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                          {(serverState.total_peer_connections || 0).toLocaleString()}
                        </Text>
                      </View>
                    </>
                  )}

                  {diskSpaceInfo && diskSpaceInfo.free > 0 && (
                    <>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                      <View style={styles.row}>
                        <Text style={[styles.rowLabel, { color: colors.text }]}>
                          {t('screens.transfer.freeDiskSpace')}
                        </Text>
                        <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                          {formatSize(diskSpaceInfo.free)}
                        </Text>
                      </View>
                    </>
                  )}

                  {externalIp && (
                    <>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                      <View style={styles.row}>
                        <Text style={[styles.rowLabel, { color: colors.text }]}>
                          {t('screens.transfer.externalIp')}
                        </Text>
                        <View style={styles.valueWithInfo}>
                          <TouchableOpacity
                            onPress={() => setInfoTooltip('externalIp')}
                            accessibilityLabel={t('common.moreInfo')}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Ionicons
                              name="information-circle-outline"
                              size={16}
                              color={colors.textSecondary}
                            />
                          </TouchableOpacity>
                          <Text
                            style={[styles.rowValue, { color: colors.textSecondary }]}
                            selectable
                          >
                            {externalIp}
                          </Text>
                        </View>
                      </View>
                    </>
                  )}
                </GlassSurface>
              </View>
            </View>
          </View>
          <View style={{ height: 40 }} />
        </ScrollView>
      </View>
    </>
  );
}

/** Content width at which Transfer switches to its two-column dashboard. */
const DASHBOARD_MIN_WIDTH = 700;

const styles = StyleSheet.create({
  dashboardColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 20,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    gap: 12,
  },
  loadingText: {
    ...typography.small,
    marginTop: spacing.lg,
    textAlign: 'center',
  },
  errorTitle: {
    ...typography.h4,
    textAlign: 'center',
  },
  retryButton: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: 12,
    marginTop: spacing.sm,
  },
  retryButtonText: {
    color: '#FFFFFF',
    ...typography.bodySemibold,
  },

  // Hero
  heroSection: {
    paddingTop: spacing.xxl,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  heroSpeedRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    width: '100%',
    marginBottom: spacing.lg,
  },
  heroSpeedItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minWidth: 0,
    paddingHorizontal: spacing.sm,
  },
  heroSpeedValue: {
    ...typography.largeTitle,
    flexShrink: 1,
  },
  heroGraphCard: {
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    paddingHorizontal: GRAPH_CARD_PADDING,
    borderRadius: 12,
  },
  heroGraphContainer: {
    height: 80,
    position: 'relative',
  },
  heroGraphOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  graphScaleCaption: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'right',
    marginTop: spacing.xs,
  },

  // Sections
  section: {
    marginTop: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  sectionHeader: {
    ...typography.label,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },
  card: {
    borderRadius: 12,
    overflow: 'hidden',
  },

  // Rows
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    minHeight: 44,
    // Match torrent-detail / Settings switch rows so UISwitch sits optically
    // centered with the label (minHeight alone leaves the control top-heavy).
    paddingVertical: 10,
  },
  rowLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  rowTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  // UISwitch's layout frame is taller than the visible control and top-weighted;
  // clip to the visual height so alignItems: 'center' on the row actually centers it.
  switchHost: {
    height: 31,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rowLabel: {
    ...typography.body,
    flex: 1,
    marginRight: spacing.md,
  },
  rowSub: {
    ...typography.caption,
    marginTop: 2,
  },
  rowValue: {
    ...typography.body,
  },
  altBadge: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginRight: 4,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.lg,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    padding: spacing.xxl,
  },
  modalTitle: {
    ...typography.h4,
    marginBottom: spacing.xs + 2,
  },
  modalSubtitle: {
    ...typography.small,
    marginBottom: spacing.xl,
  },
  modalInput: {
    borderWidth: 0.5,
    borderRadius: 12,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.md,
    ...typography.body,
    marginBottom: spacing.sm,
  },
  modalEquivalent: {
    ...typography.smallMedium,
    marginBottom: spacing.lg,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm + 2,
    marginTop: spacing.sm,
  },
  modalButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: 10,
    minWidth: 70,
    alignItems: 'center',
  },
  modalButtonLabel: {
    ...typography.bodySemibold,
  },
  valueWithInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  tooltipOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  tooltipContainer: {
    borderRadius: 16,
    padding: 20,
    maxWidth: 400,
    width: '100%',
  },
  tooltipHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  tooltipTitle: { fontSize: 20, fontWeight: '600' },
  tooltipText: { fontSize: 15, lineHeight: 22 },
  tooltipButton: {
    marginTop: 20,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  tooltipButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
});

// A render error in this tab shows a retry screen inside the tab instead of
// taking down the whole app (tabs mount eagerly under native tabs — #334).
export { AppErrorBoundary as ErrorBoundary } from '@/components/AppErrorBoundary';
