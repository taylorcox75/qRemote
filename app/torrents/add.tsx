import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Switch,
  Modal,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { FocusAwareStatusBar } from '@/components/FocusAwareStatusBar';
import { OptionPicker, OptionPickerItem } from '@/components/OptionPicker';
import { MultiSelectPicker, MultiSelectPickerItem } from '@/components/MultiSelectPicker';
import { InputModal } from '@/components/InputModal';
import { PathAutocompleteInput } from '@/components/PathAutocompleteInput';
import { useTheme } from '@/context/ThemeContext';
import { GlassSurface } from '@/components/GlassSurface';
import { GlassHeaderBackdrop } from '@/components/GlassHeaderBackdrop';
import { useToast } from '@/context/ToastContext';
import { useServer } from '@/context/ServerContext';
import { useTorrents } from '@/context/TorrentContext';
import { useSearchCart } from '@/context/SearchCartContext';
import { TORRENT_ADD_FAILED_MESSAGE, torrentsApi } from '@/services/api/torrents';
import { searchApi } from '@/services/api/search';
import { apiClient } from '@/services/api/client';
import { categoriesApi } from '@/services/api/categories';
import { tagsApi } from '@/services/api/tags';
import { applicationApi } from '@/services/api/application';
import { storageService } from '@/services/storage';
import { DEFAULT_PREFERENCES, AddTorrentDialogField } from '@/types/preferences';
import { spacing, borderRadius } from '@/constants/spacing';
import { shadows } from '@/constants/shadows';
import { typography } from '@/constants/typography';
import { extractMagnetLink } from '@/utils/magnet';
import { groupCartItemsForAdd } from '@/utils/search-cart';
import {
  buildDownloadPathOptions,
  formatKibLimitHint,
  buildAddOptionPrefill,
  parseKibLimitInput,
  resolveDefaultSavePath,
  supportsAddTorrentCookie,
  withoutTouchedFields,
  type LegacyDownloadPath,
  type PrefillableAddField,
  type SavedDownloadPath,
} from '@/utils/add-torrent-options';
import { summarizeAddBatch } from '@/utils/add-torrent-batch';
import { getErrorMessage } from '@/utils/error';
import { localizeErrorMessage } from '@/utils/localize-error';
import { useApiFeatures } from '@/context/ApiVersionContext';
import { prepareTrackerTopUp, tagNewlyDownloadedTorrent } from '@/services/search-tracker-topup';
import {
  getPrefilledDownloader,
  planPluginUrlAdd,
  PluginUrlAddPlan,
  PrefilledPlugin,
} from '@/utils/search-download';
import { clogDebug } from '@/services/connectivity-log';

type AddTorrentOptions = Parameters<typeof torrentsApi.addTorrent>[1];
type AddTorrentFileOptions = Parameters<typeof torrentsApi.addTorrentFile>[1];

/**
 * Add URLs, handing them to the search plugin that must fetch them when
 * `planPluginUrlAdd` says the server can (#284). `searchDownloadTorrent` takes
 * no options, which is why callers tell the user their options didn't apply.
 */
function addUrls(
  urls: string[],
  opts: AddTorrentOptions,
  downloader: string | undefined,
  plan: PluginUrlAddPlan,
): Promise<void> {
  if (plan === 'searchDownloadTorrent' && downloader) {
    return Promise.all(urls.map((url) => searchApi.downloadTorrent(url, downloader))).then(
      () => undefined,
    );
  }
  return torrentsApi.addTorrent(
    urls,
    plan === 'addWithDownloader' ? { ...opts, downloader } : opts,
  );
}

export default function AddTorrentFullScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const { isConnected, currentServer } = useServer();
  const serverId = currentServer?.id ?? null;
  // torrents/add stopped reading `cookie` in qBit 5.1 — hide it there.
  const { apiVersion } = useApiFeatures();
  const cookieSupported = supportsAddTorrentCookie(apiVersion);
  const { categories, tags } = useTorrents();
  const cart = useSearchCart();
  const params = useLocalSearchParams<{
    magnet?: string | string[];
    torrentFileUri?: string | string[];
    torrentFileName?: string | string[];
    sourceUrl?: string | string[];
    sourcePlugin?: string | string[];
    fromCart?: string | string[];
  }>();
  const lastAppliedMagnetRef = useRef<{ value: string; at: number } | null>(null);
  const lastAppliedTorrentFileRef = useRef<{ value: string; at: number } | null>(null);
  const lastAppliedSourceUrlRef = useRef<{ value: string; at: number } | null>(null);

  // The Search tab's cart checkout (#217) — read live rather than snapshotted
  // so removing an item here also removes it from the Search tab's cart (one
  // source of truth). Gated on fromCart so a lingering cart from a prior
  // Search-tab session doesn't leak into an add opened from elsewhere.
  // Memoized so its identity is stable when fromCart is false (a bare `[]`
  // ternary would otherwise be a new array every render, defeating the
  // useCallback below it's a dependency of).
  const fromCart = (Array.isArray(params.fromCart) ? params.fromCart[0] : params.fromCart) === '1';
  const cartItems = useMemo(() => (fromCart ? cart.items : []), [fromCart, cart.items]);

  const [fieldVisibility, setFieldVisibility] = useState<Record<AddTorrentDialogField, boolean>>(
    DEFAULT_PREFERENCES.addTorrentDialogueFields,
  );

  // Source
  const [torrentUrl, setTorrentUrl] = useState('');
  // The search plugin that must fetch `torrentUrl` when it was pre-filled from a
  // Search result whose link only that plugin can resolve (#284).
  const [sourcePlugin, setSourcePlugin] = useState<PrefilledPlugin | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<
    { uri: string; name: string; mimeType?: string }[]
  >([]);

  // Options
  const [savePath, setSavePath] = useState('');
  const [category, setCategory] = useState<string>('');
  const [tagValues, setTagValues] = useState<string[]>([]);
  const [rename, setRename] = useState('');
  const [stopped, setStopped] = useState(false);
  const [skipChecking, setSkipChecking] = useState(false);
  const [rootFolder, setRootFolder] = useState(true);
  const [tmmMode, setTmmMode] = useState<'automatic' | 'manual'>('manual');
  const [useDownloadPath, setUseDownloadPath] = useState(false);
  const [downloadPath, setDownloadPath] = useState('');
  const [serverTempPath, setServerTempPath] = useState('');
  const [serverSavePath, setServerSavePath] = useState('');
  const [sequentialDownload, setSequentialDownload] = useState(false);
  const [firstLastPiecePrio, setFirstLastPiecePrio] = useState(false);
  const [dlLimit, setDlLimit] = useState('');
  const [upLimit, setUpLimit] = useState('');
  const [ratioLimit, setRatioLimit] = useState('');
  const [seedingTimeLimit, setSeedingTimeLimit] = useState('');
  const [cookie, setCookie] = useState('');

  const [adding, setAdding] = useState(false);

  // Pickers/modals
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const [tagsPickerVisible, setTagsPickerVisible] = useState(false);

  const [createCategoryNameVisible, setCreateCategoryNameVisible] = useState(false);
  const [createCategoryPathVisible, setCreateCategoryPathVisible] = useState(false);
  const [pendingNewCategoryName, setPendingNewCategoryName] = useState('');
  const [pendingNewCategoryPath, setPendingNewCategoryPath] = useState('');

  const [createTagVisible, setCreateTagVisible] = useState(false);

  const [tmmTooltipVisible, setTmmTooltipVisible] = useState(false);

  // Editable options are prefilled once per open (per server) and never over a
  // field the user has already edited — a re-focus or a late server-preferences
  // reply used to reset what they had typed. Field visibility still refreshes
  // on every focus.
  const touchedOptionsRef = useRef(new Set<PrefillableAddField>());
  const prefilledServerRef = useRef<string | null | undefined>(undefined);
  const touchOption = useCallback((...fields: PrefillableAddField[]) => {
    fields.forEach((field) => touchedOptionsRef.current.add(field));
  }, []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = async () => {
        let savedDownloadPath: SavedDownloadPath | undefined;
        let legacyDownloadPath: LegacyDownloadPath | undefined;
        let localDefaultSavePath: string | undefined;
        let localPrefs: { pauseOnAdd?: boolean; defaultPriority?: number | string } | null = null;
        try {
          const prefs = await storageService.getPreferences();
          const stored = (prefs.addTorrentDialogueFields as Partial<typeof fieldVisibility>) || {};
          const normalized = {
            ...DEFAULT_PREFERENCES.addTorrentDialogueFields,
            ...stored,
            source: true,
          };
          setFieldVisibility(normalized);
          if (stored.source === false) {
            await storageService.updatePreferences({ addTorrentDialogueFields: normalized });
          }
          localPrefs = prefs;
          savedDownloadPath = serverId
            ? prefs.addTorrentDownloadPathByServer?.[serverId]
            : undefined;
          localDefaultSavePath = prefs.defaultSavePath;
          if (!savedDownloadPath && prefs.lastUseDownloadPath === true) {
            // Pre-per-server choice — only trusted when there is a single server.
            const servers = await storageService.getServers().catch(() => []);
            legacyDownloadPath = {
              lastUseDownloadPath: prefs.lastUseDownloadPath,
              lastDownloadPath: prefs.lastDownloadPath,
              serverCount: servers.length,
            };
          }
        } catch {
          setFieldVisibility(DEFAULT_PREFERENCES.addTorrentDialogueFields);
        }

        // Save path and download path come from the connected server, never from a
        // device-wide cache — that cache belonged to whichever server last wrote it.
        // The locally saved Default save path is only the last resort, when the
        // server answers neither request.
        const serverPrefs = await applicationApi.getPreferences().catch((error: unknown) => {
          clogDebug(
            'ADD',
            `Preferences unavailable for save path prefill: ${getErrorMessage(error)}`,
          );
          return null;
        });
        const defaultSavePath = resolveDefaultSavePath({
          serverSavePath: serverPrefs?.save_path,
          serverPrefsLoaded: !!serverPrefs,
          defaultSavePathResult: serverPrefs
            ? undefined
            : await applicationApi.getDefaultSavePath().catch((error: unknown) => {
                clogDebug('ADD', `Default save path unavailable: ${getErrorMessage(error)}`);
                return null;
              }),
          localDefaultSavePath,
        });
        if (cancelled) return;
        if (serverPrefs) {
          setServerTempPath(serverPrefs.temp_path || '');
          setServerSavePath(serverPrefs.save_path || '');
        }
        if (prefilledServerRef.current === serverId) return;
        prefilledServerRef.current = serverId;
        const prefill = withoutTouchedFields(
          buildAddOptionPrefill({
            localPrefs,
            savedDownloadPath,
            legacyDownloadPath,
            serverPrefs,
            defaultSavePath,
          }),
          touchedOptionsRef.current,
        );
        if (prefill.savePath !== undefined) setSavePath(prefill.savePath);
        if (prefill.useDownloadPath !== undefined) setUseDownloadPath(prefill.useDownloadPath);
        if (prefill.downloadPath !== undefined) setDownloadPath(prefill.downloadPath);
        if (prefill.tmmMode !== undefined) setTmmMode(prefill.tmmMode);
        if (prefill.stopped !== undefined) setStopped(prefill.stopped);
        if (prefill.firstLastPiecePrio !== undefined) {
          setFirstLastPiecePrio(prefill.firstLastPiecePrio);
        }
      };
      load();
      return () => {
        cancelled = true;
      };
    }, [serverId]),
  );

  const categoryOptions: OptionPickerItem[] = useMemo(() => {
    const items: OptionPickerItem[] = [
      { label: t('screens.addTorrent.none'), value: '', icon: 'remove-circle-outline' },
      ...Object.keys(categories)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ label: name, value: name, icon: 'folder-outline' as const })),
      {
        label: t('screens.addTorrent.createNewCategory'),
        value: '__create__',
        icon: 'add-circle-outline',
      },
    ];
    return items;
  }, [categories, t]);

  const tagOptions: MultiSelectPickerItem[] = useMemo(() => {
    return (tags || [])
      .slice()
      .sort((a, b) => a.localeCompare(b))
      .map((tag) => ({ label: tag, value: tag, icon: 'pricetag-outline' }));
  }, [tags]);

  const handlePickFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/x-bittorrent', 'application/octet-stream', '*/*'],
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (result.canceled) return;
      const files = (result.assets || [])
        .filter((file) => !!file?.uri)
        .map((file) => ({
          uri: file.uri,
          name: file.name || 'torrent.torrent',
          mimeType: file.mimeType,
        }));
      if (!files.length) return;
      setSelectedFiles((prev) => [...prev, ...files]);
    } catch {
      showToast(t('errors.failedToPickFile'), 'error');
    }
  }, [showToast, t]);

  const handleRemoveFile = useCallback((index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const persistDownloadPathPref = useCallback(
    async (overrides: { useDownloadPath?: boolean; downloadPath?: string }) => {
      try {
        if (!serverId) return;
        // Functional update: the map is read inside the write queue, so an
        // overlapping write can't drop another server's entry.
        await storageService.updatePreferences((prefs) => ({
          addTorrentDownloadPathByServer: {
            ...(prefs.addTorrentDownloadPathByServer || {}),
            [serverId]: {
              useDownloadPath: overrides.useDownloadPath ?? useDownloadPath,
              downloadPath: overrides.downloadPath ?? downloadPath,
            },
          },
        }));
      } catch {
        // Ignore save errors — this is a convenience default, not critical state.
      }
    },
    [serverId, useDownloadPath, downloadPath],
  );

  const applyCategorySavePath = useCallback(
    (newCategory: string) => {
      const newPath = newCategory ? categories?.[newCategory]?.savePath || '' : '';
      if (newPath) {
        touchOption('savePath');
        setSavePath(newPath);
      }
    },
    [categories, touchOption],
  );

  // Closes over ~18 individual field values and is recreated every render,
  // which forces handleSubmit's useCallback below to recreate every render
  // too — a memoization miss, not a staleness bug (buildOptions is always
  // the current-render closure). Enumerating its full dependency list on
  // that useCallback risks introducing a real stale-closure bug for no
  // functional benefit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const buildOptions = (): AddTorrentOptions & AddTorrentFileOptions => {
    const opts: Record<string, unknown> = {};

    // Sent even when the Save Path field is hidden, like an HTML hidden input:
    // picking a category still fills savePath with the category's folder, and
    // in manual TMM qBittorrent won't apply that folder on its own — dropping
    // it here sent the torrent to the server's default path instead.
    if (tmmMode === 'manual' && savePath.trim()) {
      opts.savepath = savePath.trim();
    }
    if (fieldVisibility.category && category) opts.category = category;
    if (fieldVisibility.tags && tagValues.length > 0) opts.tags = tagValues;
    if (fieldVisibility.rename && rename.trim()) opts.rename = rename.trim();
    if (fieldVisibility.stopped) opts.stopped = stopped;
    if (fieldVisibility.skipChecking) opts.skip_checking = skipChecking;
    if (fieldVisibility.rootFolder) opts.root_folder = rootFolder;
    if (fieldVisibility.autoTMM) opts.autoTMM = tmmMode === 'automatic';
    Object.assign(
      opts,
      buildDownloadPathOptions({
        fieldVisible: fieldVisibility.useDownloadPath,
        manualTmm: tmmMode === 'manual',
        useDownloadPath,
        downloadPath,
      }),
    );
    if (fieldVisibility.sequentialDownload) opts.sequentialDownload = sequentialDownload;
    if (fieldVisibility.firstLastPiecePrio) opts.firstLastPiecePrio = firstLastPiecePrio;

    // Typed in KiB/s like every other limit input; torrents/add takes bytes/s.
    if (fieldVisibility.dlLimit) {
      const bytes = parseKibLimitInput(dlLimit);
      if (bytes !== undefined) opts.dlLimit = bytes;
    }
    if (fieldVisibility.upLimit) {
      const bytes = parseKibLimitInput(upLimit);
      if (bytes !== undefined) opts.upLimit = bytes;
    }
    if (fieldVisibility.ratioLimit && ratioLimit.trim()) {
      const n = Number(ratioLimit);
      if (!Number.isNaN(n)) opts.ratioLimit = n;
    }
    if (fieldVisibility.seedingTimeLimit && seedingTimeLimit.trim()) {
      const n = Number(seedingTimeLimit);
      if (!Number.isNaN(n)) opts.seedingTimeLimit = n;
    }
    if (fieldVisibility.cookie && cookieSupported && cookie.trim()) opts.cookie = cookie.trim();

    return opts as AddTorrentOptions & AddTorrentFileOptions;
  };

  const handleSubmit = useCallback(async () => {
    if (!isConnected) {
      showToast(t('toast.notConnected'), 'error');
      return;
    }
    const urls = torrentUrl
      .split('\n')
      .map((url) => url.trim())
      .filter(Boolean);
    const sourceOk =
      (urls.length > 0 || selectedFiles.length > 0 || cartItems.length > 0) &&
      fieldVisibility.source;
    if (!sourceOk) {
      showToast(t('errors.enterUrlOrMagnet'), 'error');
      return;
    }

    setAdding(true);
    try {
      const opts = buildOptions();
      const features = apiClient.getApiFeatures();
      // Plugin-resolved Search links (HTML page → magnet, …) must be fetched by their
      // plugin, or qBittorrent downloads the page, fails to parse it and still
      // answers 200 (#284). The typed/pre-filled URL only qualifies while untouched.
      const typedDownloader = getPrefilledDownloader(urls, sourcePlugin);
      const typedPlan = planPluginUrlAdd(typedDownloader, features);
      let usedDefaultOptions = typedPlan === 'searchDownloadTorrent';
      // One entry per request. `source` is the form input it came from, `cartUrls` are
      // the cart items it carries; `tagging` are background follow-ups (tag polls on 5.0–5.1,
      // tracker top-ups for carted groups) to start once it succeeds.
      const tasks: {
        promise: Promise<void>;
        source: 'files' | 'urls' | 'cart';
        cartUrls: string[];
        tagging: (() => Promise<void>)[];
      }[] = [];
      if (selectedFiles.length > 0) {
        tasks.push({
          promise: torrentsApi.addTorrentFile(
            selectedFiles.map((file) => ({ uri: file.uri, name: file.name, type: file.mimeType })),
            opts,
          ),
          source: 'files',
          cartUrls: [],
          tagging: [],
        });
      }
      if (urls.length > 0) {
        tasks.push({
          promise: addUrls(urls, opts, typedDownloader, typedPlan),
          source: 'urls',
          cartUrls: [],
          tagging: [],
        });
      }
      if (cartItems.length > 0) {
        // Cart checkout goes through torrents/add (#217) — the whole point of the
        // batch dialogue is that savepath/category/tags apply. Plugin-resolved items
        // (#284) are grouped apart (groupCartItemsForAdd) and added with their
        // `downloader`; only on a server that can't do that (5.0–5.1) do they fall
        // back to search/downloadTorrent, which takes no options at all.
        const prefs = await storageService.getPreferences().catch(() => null);
        const groups = groupCartItemsForAdd(cartItems, !!prefs?.autoCategorizeByTracker);
        for (const group of groups) {
          const groupPlan = planPluginUrlAdd(group.downloader, features);
          const items = cartItems.filter((item) => group.urls.includes(item.fileUrl));
          const tagging: (() => Promise<void>)[] = [];
          // A carted group of duplicates (#343): attach the other sources' trackers
          // once its torrent exists. Checked before the add — see prepareTrackerTopUp.
          const topUps = await Promise.all(
            items.map((item) =>
              item.trackerFollowUp ? prepareTrackerTopUp(item.trackerFollowUp, new Set()) : null,
            ),
          );
          for (const startTopUp of topUps) {
            if (startTopUp) tagging.push(async () => startTopUp());
          }
          if (groupPlan === 'searchDownloadTorrent') {
            usedDefaultOptions = true;
            // search/downloadTorrent takes no tags, so apply the indexer tag once
            // each torrent shows up by name (same best-effort poll as instant add).
            if (group.tag) {
              const tag = group.tag;
              for (const item of items) {
                tagging.push(() => tagNewlyDownloadedTorrent(item.fileName, tag));
              }
            }
          }
          tasks.push({
            promise: addUrls(
              items.map((item) => item.addUrl ?? item.fileUrl),
              {
                ...opts,
                tags: group.tag ? [...(opts?.tags ?? []), group.tag] : opts?.tags,
              },
              group.downloader,
              groupPlan,
            ),
            source: 'cart',
            cartUrls: group.urls,
            tagging,
          });
        }
      }
      // allSettled, not all: a request answering `Fails.` (all duplicates) must not
      // fail the submit when the others added torrents (see utils/add-torrent-batch.ts).
      const results = await Promise.allSettled(tasks.map((task) => task.promise));
      const summary = summarizeAddBatch(results, TORRENT_ADD_FAILED_MESSAGE);
      if (summary.outcome === 'allDuplicates') {
        // Nothing was added because everything is already in qBittorrent.
        showToast(localizeErrorMessage(getErrorMessage(summary.firstError), t), 'error');
        return;
      }
      for (const index of summary.succeeded) {
        for (const startTagging of tasks[index].tagging) void startTagging();
      }
      if (summary.hasRetryableFailures) {
        // Stay open with only the failed inputs left, so they can be retried;
        // anything added or already present leaves the form.
        for (const index of summary.resolved) {
          const task = tasks[index];
          if (task.source === 'files') setSelectedFiles([]);
          else if (task.source === 'urls') {
            setTorrentUrl('');
            setSourcePlugin(null);
          } else for (const url of task.cartUrls) cart.remove(url);
        }
        showToast(localizeErrorMessage(getErrorMessage(summary.firstOtherError), t), 'error');
        return;
      }
      if (summary.outcome === 'partialDuplicates') {
        showToast(t('toast.someAlreadyInQbittorrent'), 'info');
      } else if (usedDefaultOptions) {
        showToast(t('toast.pluginAddDefaultOptions'), 'info', 6000);
      } else {
        showToast(
          t('toast.torrentAdded', {
            count: urls.length + selectedFiles.length + cartItems.length,
          }),
          'success',
        );
      }
      // Every request either succeeded or found its torrents already present.
      if (cartItems.length > 0) cart.clear();
      router.back();
    } catch {
      showToast(t('errors.failedToAdd'), 'error');
    } finally {
      setAdding(false);
    }
  }, [
    buildOptions,
    cart,
    cartItems,
    fieldVisibility.source,
    isConnected,
    router,
    selectedFiles,
    showToast,
    sourcePlugin,
    t,
    torrentUrl,
  ]);

  const selectedTagsLabel = useMemo(() => {
    if (!tagValues.length) return t('screens.addTorrent.none');
    if (tagValues.length === 1) return tagValues[0];
    return t('screens.addTorrent.selectedCount', { count: tagValues.length });
  }, [t, tagValues]);

  const showField = (field: AddTorrentDialogField) => fieldVisibility[field] === true;
  const showCookie = showField('cookie') && cookieSupported;

  useEffect(() => {
    const rawMagnet = Array.isArray(params.magnet) ? params.magnet[0] : params.magnet;
    const magnetLink = extractMagnetLink(rawMagnet);
    if (!magnetLink) return;

    const now = Date.now();
    if (
      lastAppliedMagnetRef.current &&
      lastAppliedMagnetRef.current.value === magnetLink &&
      now - lastAppliedMagnetRef.current.at < 1500
    ) {
      return;
    }

    lastAppliedMagnetRef.current = { value: magnetLink, at: now };
    setTorrentUrl(magnetLink);
    setSourcePlugin(null);
  }, [params.magnet]);

  // Search tab's + button (#217), full-dialogue branch. Assigned verbatim —
  // NOT run through extractMagnetLink, which returns null for a plain
  // https://…/file.torrent — Search results are frequently non-magnet direct
  // download URLs, and this screen's textarea already accepts any URL typed
  // by hand. A result only its own plugin can resolve also brings a sourcePlugin
  // param, remembered with the URL so submit can hand the add to that plugin (#284).
  useEffect(() => {
    const rawSourceUrl = Array.isArray(params.sourceUrl) ? params.sourceUrl[0] : params.sourceUrl;
    const sourceUrl = rawSourceUrl?.trim();
    if (!sourceUrl) return;
    const rawSourcePlugin = Array.isArray(params.sourcePlugin)
      ? params.sourcePlugin[0]
      : params.sourcePlugin;
    const pluginName = rawSourcePlugin?.trim();

    const now = Date.now();
    if (
      lastAppliedSourceUrlRef.current &&
      lastAppliedSourceUrlRef.current.value === sourceUrl &&
      now - lastAppliedSourceUrlRef.current.at < 1500
    ) {
      return;
    }

    lastAppliedSourceUrlRef.current = { value: sourceUrl, at: now };
    setTorrentUrl(sourceUrl);
    setSourcePlugin(pluginName ? { url: sourceUrl, plugin: pluginName } : null);
  }, [params.sourceUrl, params.sourcePlugin]);

  useEffect(() => {
    const fileUri = Array.isArray(params.torrentFileUri)
      ? params.torrentFileUri[0]
      : params.torrentFileUri;
    if (!fileUri) return;

    const now = Date.now();
    if (
      lastAppliedTorrentFileRef.current &&
      lastAppliedTorrentFileRef.current.value === fileUri &&
      now - lastAppliedTorrentFileRef.current.at < 1500
    ) {
      return;
    }

    lastAppliedTorrentFileRef.current = { value: fileUri, at: now };
    const rawName = Array.isArray(params.torrentFileName)
      ? params.torrentFileName[0]
      : params.torrentFileName;
    setSelectedFiles((prev) => [
      ...prev,
      { uri: fileUri, name: rawName || 'download.torrent', mimeType: 'application/x-bittorrent' },
    ]);
  }, [params.torrentFileUri, params.torrentFileName]);

  return (
    <>
      <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <SafeAreaView
        style={[styles.container, { backgroundColor: colors.background }]}
        edges={['top', 'left', 'right']}
      >
        <View style={[styles.header, { borderBottomColor: colors.surfaceOutline }]}>
          <GlassHeaderBackdrop borderOverlap={1} />
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.headerButton}
            activeOpacity={0.7}
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            {t('screens.torrents.addTorrent')}
          </Text>
          <View style={styles.headerButton} />
        </View>

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) + 24 },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {showField('source') && (
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.addTorrent.source').toUpperCase()}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  {cartItems.length > 0 && (
                    <>
                      <View style={styles.block}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.fromSearch')}
                        </Text>
                        <View
                          style={[
                            styles.fileListContainer,
                            { borderColor: colors.primary, backgroundColor: colors.background },
                          ]}
                        >
                          <ScrollView style={styles.fileListScroll} nestedScrollEnabled>
                            {cartItems.map((item, index) => (
                              <View
                                key={item.fileUrl}
                                style={[
                                  styles.fileListRow,
                                  index > 0 && {
                                    borderTopColor: colors.surfaceOutline,
                                    borderTopWidth: 1,
                                  },
                                ]}
                              >
                                <Ionicons name="cart-outline" size={18} color={colors.primary} />
                                <Text
                                  style={[styles.fileListRowText, { color: colors.text }]}
                                  numberOfLines={1}
                                >
                                  {item.fileName}
                                  {item.sourceCount
                                    ? ` · ${t('screens.search.sourcesCount', { count: item.sourceCount })}`
                                    : ''}
                                </Text>
                                <TouchableOpacity
                                  onPress={() => cart.remove(item.fileUrl)}
                                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                  accessibilityLabel={t('common.remove')}
                                >
                                  <Ionicons
                                    name="close-circle"
                                    size={18}
                                    color={colors.textSecondary}
                                  />
                                </TouchableOpacity>
                              </View>
                            ))}
                          </ScrollView>
                        </View>
                      </View>

                      <View
                        style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  <View style={styles.block}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>
                      {t('screens.torrents.urlOrMagnet')}
                    </Text>
                    <TextInput
                      style={[
                        styles.textArea,
                        {
                          backgroundColor: colors.background,
                          color: colors.text,
                          borderColor: colors.surfaceOutline,
                        },
                      ]}
                      value={torrentUrl}
                      onChangeText={setTorrentUrl}
                      placeholder={t('placeholders.magnetLink')}
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      numberOfLines={3}
                      autoCapitalize="none"
                      autoCorrect={false}
                      textAlignVertical="top"
                    />
                    <Text style={[styles.hint, { color: colors.textSecondary }]}>
                      {t('screens.torrents.magnetMultiHint')}
                    </Text>
                  </View>

                  <View
                    style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                  />

                  <View style={styles.block}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>
                      {t('screens.addTorrent.torrentFile')}
                    </Text>
                    {selectedFiles.length > 0 && (
                      <View
                        style={[
                          styles.fileListContainer,
                          { borderColor: colors.success, backgroundColor: colors.background },
                        ]}
                      >
                        <ScrollView style={styles.fileListScroll} nestedScrollEnabled>
                          {selectedFiles.map((file, index) => (
                            <View
                              key={`${file.uri}-${index}`}
                              style={[
                                styles.fileListRow,
                                index > 0 && {
                                  borderTopColor: colors.surfaceOutline,
                                  borderTopWidth: 1,
                                },
                              ]}
                            >
                              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                              <Text
                                style={[styles.fileListRowText, { color: colors.text }]}
                                numberOfLines={1}
                              >
                                {file.name}
                              </Text>
                              <TouchableOpacity
                                onPress={() => handleRemoveFile(index)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                accessibilityLabel={t('common.remove')}
                              >
                                <Ionicons
                                  name="close-circle"
                                  size={18}
                                  color={colors.textSecondary}
                                />
                              </TouchableOpacity>
                            </View>
                          ))}
                        </ScrollView>
                      </View>
                    )}
                    <TouchableOpacity
                      style={[
                        styles.pickerButton,
                        {
                          backgroundColor: colors.background,
                          borderColor: colors.surfaceOutline,
                        },
                      ]}
                      onPress={handlePickFile}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="document" size={20} color={colors.text} />
                      <Text style={[styles.pickerText, { color: colors.text }]} numberOfLines={1}>
                        {selectedFiles.length > 0
                          ? t('screens.torrents.addMoreFiles')
                          : t('screens.torrents.selectTorrentFile')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </GlassSurface>
              </View>
            )}

            <View style={styles.section}>
              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  { backgroundColor: colors.primary },
                  adding && { opacity: 0.6 },
                ]}
                onPress={handleSubmit}
                disabled={adding}
                activeOpacity={0.8}
              >
                {adding ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>{t('common.add')}</Text>
                )}
              </TouchableOpacity>
            </View>

            {(showField('autoTMM') || showField('savePath') || showField('useDownloadPath')) && (
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.addTorrent.destination').toUpperCase()}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  {showField('autoTMM') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons name="sync-outline" size={22} color={colors.primary} />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.autoTMM')}
                          </Text>
                          <TouchableOpacity
                            onPress={() => setTmmTooltipVisible(true)}
                            accessibilityLabel={t('common.moreInfo')}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            style={styles.infoIconButton}
                          >
                            <Ionicons
                              name="information-circle-outline"
                              size={18}
                              color={colors.textSecondary}
                            />
                          </TouchableOpacity>
                        </View>
                        <Switch
                          value={tmmMode === 'automatic'}
                          onValueChange={(value) => {
                            touchOption('tmmMode');
                            setTmmMode(value ? 'automatic' : 'manual');
                            if (value && useDownloadPath) {
                              touchOption('useDownloadPath');
                              setUseDownloadPath(false);
                              void persistDownloadPathPref({ useDownloadPath: false });
                            }
                          }}
                          trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                          ios_backgroundColor={colors.surfaceOutline}
                        />
                      </View>
                      {(showField('savePath') || showField('useDownloadPath')) && (
                        <View
                          style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                        />
                      )}
                    </>
                  )}

                  {showField('savePath') && (
                    <>
                      <View style={[styles.block, tmmMode === 'automatic' && styles.disabledBlock]}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.savePath')}
                        </Text>
                        <PathAutocompleteInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.background,
                              color: colors.text,
                              borderColor: colors.surfaceOutline,
                            },
                          ]}
                          value={tmmMode === 'automatic' ? serverSavePath : savePath}
                          onChangeText={(value) => {
                            touchOption('savePath');
                            setSavePath(value);
                          }}
                          editable={tmmMode === 'manual'}
                          placeholder={t('screens.addTorrent.savePathPlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                        />
                      </View>
                      {showField('useDownloadPath') && (
                        <View
                          style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                        />
                      )}
                    </>
                  )}

                  {showField('useDownloadPath') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons name="folder-open-outline" size={22} color={colors.primary} />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.useDownloadPath')}
                          </Text>
                        </View>
                        <Switch
                          value={useDownloadPath}
                          disabled={tmmMode === 'automatic'}
                          onValueChange={(value) => {
                            touchOption('useDownloadPath');
                            setUseDownloadPath(value);
                            if (value && !downloadPath.trim() && serverTempPath) {
                              touchOption('downloadPath');
                              setDownloadPath(serverTempPath);
                              void persistDownloadPathPref({
                                useDownloadPath: value,
                                downloadPath: serverTempPath,
                              });
                            } else {
                              void persistDownloadPathPref({ useDownloadPath: value });
                            }
                          }}
                          trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                          ios_backgroundColor={colors.surfaceOutline}
                        />
                      </View>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                      {useDownloadPath && (
                        <View
                          style={[
                            styles.blockTight,
                            tmmMode === 'automatic' && styles.disabledBlock,
                          ]}
                        >
                          <Text style={[styles.label, { color: colors.textSecondary }]}>
                            {t('screens.addTorrent.downloadPath')}
                          </Text>
                          <PathAutocompleteInput
                            style={[
                              styles.input,
                              {
                                backgroundColor: colors.background,
                                color: colors.text,
                                borderColor: colors.surfaceOutline,
                              },
                            ]}
                            value={downloadPath}
                            onChangeText={(value) => {
                              touchOption('downloadPath');
                              setDownloadPath(value);
                            }}
                            onBlur={() => void persistDownloadPathPref({})}
                            editable={tmmMode === 'manual'}
                            placeholder={t('screens.addTorrent.downloadPathPlaceholder')}
                            placeholderTextColor={colors.textSecondary}
                          />
                        </View>
                      )}
                    </>
                  )}
                </GlassSurface>
              </View>
            )}

            {(showField('category') || showField('tags')) && (
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.addTorrent.categoryAndTags').toUpperCase()}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  {showField('category') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons name="folder-open-outline" size={22} color={colors.primary} />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.category')}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.pickerInline}
                          onPress={() => setCategoryPickerVisible(true)}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.pickerInlineText, { color: colors.text }]}>
                            {category || t('screens.addTorrent.none')}
                          </Text>
                          <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
                        </TouchableOpacity>
                      </View>
                      {showField('tags') && (
                        <View
                          style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                        />
                      )}
                    </>
                  )}

                  {showField('tags') && (
                    <View style={styles.settingRow}>
                      <View style={styles.settingLeft}>
                        <Ionicons name="pricetag-outline" size={22} color={colors.primary} />
                        <Text style={[styles.settingLabel, { color: colors.text }]}>
                          {t('screens.addTorrent.tags')}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <TouchableOpacity
                          onPress={() => setCreateTagVisible(true)}
                          activeOpacity={0.7}
                          accessibilityLabel={t('screens.settings.createTag')}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons name="add-circle-outline" size={22} color={colors.primary} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.pickerInline}
                          onPress={() => setTagsPickerVisible(true)}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.pickerInlineText, { color: colors.text }]}>
                            {selectedTagsLabel}
                          </Text>
                          <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </GlassSurface>
              </View>
            )}

            {(showField('rename') ||
              showField('stopped') ||
              showField('skipChecking') ||
              showField('rootFolder') ||
              showField('sequentialDownload') ||
              showField('firstLastPiecePrio')) && (
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.addTorrent.options').toUpperCase()}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  {showField('rename') && (
                    <>
                      <View style={styles.block}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.rename')}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.background,
                              color: colors.text,
                              borderColor: colors.surfaceOutline,
                            },
                          ]}
                          value={rename}
                          onChangeText={setRename}
                          placeholder={t('screens.addTorrent.renamePlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                        />
                      </View>
                      <View
                        style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('stopped') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons name="pause-circle-outline" size={22} color={colors.primary} />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.startPaused')}
                          </Text>
                        </View>
                        <Switch
                          value={stopped}
                          onValueChange={(value) => {
                            touchOption('stopped');
                            setStopped(value);
                          }}
                          trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                          ios_backgroundColor={colors.surfaceOutline}
                        />
                      </View>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('skipChecking') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons
                            name="checkmark-done-outline"
                            size={22}
                            color={colors.primary}
                          />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.skipChecking')}
                          </Text>
                        </View>
                        <Switch
                          value={skipChecking}
                          onValueChange={setSkipChecking}
                          trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                          ios_backgroundColor={colors.surfaceOutline}
                        />
                      </View>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('rootFolder') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons name="folder-outline" size={22} color={colors.primary} />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.createRootFolder')}
                          </Text>
                        </View>
                        <Switch
                          value={rootFolder}
                          onValueChange={setRootFolder}
                          trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                          ios_backgroundColor={colors.surfaceOutline}
                        />
                      </View>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('sequentialDownload') && (
                    <>
                      <View style={styles.settingRow}>
                        <View style={styles.settingLeft}>
                          <Ionicons name="swap-vertical-outline" size={22} color={colors.primary} />
                          <Text style={[styles.settingLabel, { color: colors.text }]}>
                            {t('screens.addTorrent.sequentialDownload')}
                          </Text>
                        </View>
                        <Switch
                          value={sequentialDownload}
                          onValueChange={setSequentialDownload}
                          trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                          ios_backgroundColor={colors.surfaceOutline}
                        />
                      </View>
                      <View
                        style={[styles.separator, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('firstLastPiecePrio') && (
                    <View style={styles.settingRow}>
                      <View style={styles.settingLeft}>
                        <Ionicons name="layers-outline" size={22} color={colors.primary} />
                        <Text style={[styles.settingLabel, { color: colors.text }]}>
                          {t('screens.addTorrent.firstLastPiecePriority')}
                        </Text>
                      </View>
                      <Switch
                        value={firstLastPiecePrio}
                        onValueChange={(value) => {
                          touchOption('firstLastPiecePrio');
                          setFirstLastPiecePrio(value);
                        }}
                        trackColor={{ false: colors.surfaceOutline, true: colors.success }}
                        ios_backgroundColor={colors.surfaceOutline}
                      />
                    </View>
                  )}
                </GlassSurface>
              </View>
            )}

            {(showField('dlLimit') ||
              showField('upLimit') ||
              showField('ratioLimit') ||
              showField('seedingTimeLimit') ||
              showCookie) && (
              <View style={styles.section}>
                <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>
                  {t('screens.addTorrent.limits').toUpperCase()}
                </Text>
                <GlassSurface
                  glass={false}
                  style={[styles.card, { backgroundColor: colors.surface }]}
                >
                  {showField('dlLimit') && (
                    <>
                      <View style={styles.block}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.dlLimitKib')}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.background,
                              color: colors.text,
                              borderColor: colors.surfaceOutline,
                            },
                          ]}
                          value={dlLimit}
                          onChangeText={setDlLimit}
                          keyboardType="numeric"
                          placeholder={t('screens.addTorrent.numberPlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                        />
                        {formatKibLimitHint(dlLimit) && (
                          <Text style={[styles.hint, { color: colors.textSecondary }]}>
                            = {formatKibLimitHint(dlLimit)}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('upLimit') && (
                    <>
                      <View style={styles.block}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.upLimitKib')}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.background,
                              color: colors.text,
                              borderColor: colors.surfaceOutline,
                            },
                          ]}
                          value={upLimit}
                          onChangeText={setUpLimit}
                          keyboardType="numeric"
                          placeholder={t('screens.addTorrent.numberPlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                        />
                        {formatKibLimitHint(upLimit) && (
                          <Text style={[styles.hint, { color: colors.textSecondary }]}>
                            = {formatKibLimitHint(upLimit)}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('ratioLimit') && (
                    <>
                      <View style={styles.block}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.ratioLimit')}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.background,
                              color: colors.text,
                              borderColor: colors.surfaceOutline,
                            },
                          ]}
                          value={ratioLimit}
                          onChangeText={setRatioLimit}
                          keyboardType="numeric"
                          placeholder={t('screens.addTorrent.numberPlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                        />
                      </View>
                      <View
                        style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showField('seedingTimeLimit') && (
                    <>
                      <View style={styles.block}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>
                          {t('screens.addTorrent.seedingTimeLimit')}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.background,
                              color: colors.text,
                              borderColor: colors.surfaceOutline,
                            },
                          ]}
                          value={seedingTimeLimit}
                          onChangeText={setSeedingTimeLimit}
                          keyboardType="numeric"
                          placeholder={t('screens.addTorrent.numberPlaceholder')}
                          placeholderTextColor={colors.textSecondary}
                        />
                      </View>
                      <View
                        style={[styles.separatorFull, { backgroundColor: colors.surfaceOutline }]}
                      />
                    </>
                  )}

                  {showCookie && (
                    <View style={styles.block}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>
                        {t('screens.addTorrent.cookie')}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.background,
                            color: colors.text,
                            borderColor: colors.surfaceOutline,
                          },
                        ]}
                        value={cookie}
                        onChangeText={setCookie}
                        placeholder={t('screens.addTorrent.cookiePlaceholder')}
                        placeholderTextColor={colors.textSecondary}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </View>
                  )}
                </GlassSurface>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <OptionPicker
        visible={categoryPickerVisible}
        title={t('screens.addTorrent.category')}
        options={categoryOptions}
        selectedValue={category}
        onSelect={(value) => {
          if (value === '__create__') {
            setCategoryPickerVisible(false);
            setPendingNewCategoryName('');
            setPendingNewCategoryPath('');
            setCreateCategoryNameVisible(true);
            return;
          }
          setCategory(value);
          setCategoryPickerVisible(false);
          applyCategorySavePath(value);
        }}
        onClose={() => setCategoryPickerVisible(false)}
      />

      <Modal
        visible={tmmTooltipVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setTmmTooltipVisible(false)}
      >
        <TouchableOpacity
          style={styles.tooltipOverlay}
          activeOpacity={1}
          onPress={() => setTmmTooltipVisible(false)}
        >
          <GlassSurface style={[styles.tooltipContainer, { backgroundColor: colors.surface }]}>
            <View style={styles.tooltipHeader}>
              <Ionicons name="sync-outline" size={24} color={colors.primary} />
              <Text style={[styles.tooltipTitle, { color: colors.text }]}>
                {t('screens.addTorrent.autoTMM')}
              </Text>
            </View>
            <Text style={[styles.tooltipText, { color: colors.text }]}>
              {t('screens.addTorrent.tmmTooltip')}
            </Text>
            <TouchableOpacity
              style={[styles.tooltipButton, { backgroundColor: colors.primary }]}
              onPress={() => setTmmTooltipVisible(false)}
            >
              <Text style={styles.tooltipButtonText}>{t('server.gotIt')}</Text>
            </TouchableOpacity>
          </GlassSurface>
        </TouchableOpacity>
      </Modal>

      <MultiSelectPicker
        visible={tagsPickerVisible}
        title={t('screens.addTorrent.tags')}
        options={tagOptions}
        selectedValues={tagValues}
        onChange={setTagValues}
        onClose={() => setTagsPickerVisible(false)}
      />

      <InputModal
        visible={createCategoryNameVisible}
        title={t('screens.addTorrent.createNewCategory')}
        message={t('screens.addTorrent.enterCategoryName')}
        placeholder={t('screens.settings.categoryName')}
        defaultValue={pendingNewCategoryName}
        keyboardType="default"
        onCancel={() => setCreateCategoryNameVisible(false)}
        onConfirm={(value) => {
          const name = value.trim();
          if (!name) {
            showToast(t('errors.enterCategoryName'), 'error');
            return;
          }
          setPendingNewCategoryName(name);
          setCreateCategoryNameVisible(false);
          setCreateCategoryPathVisible(true);
        }}
      />
      <InputModal
        visible={createCategoryPathVisible}
        title={t('screens.addTorrent.createNewCategory')}
        message={t('screens.addTorrent.enterCategorySavePathOptional')}
        placeholder={t('screens.settings.savePathOptional')}
        defaultValue={pendingNewCategoryPath}
        keyboardType="default"
        allowEmpty
        pathAutocomplete
        onCancel={() => setCreateCategoryPathVisible(false)}
        onConfirm={async (value) => {
          const path = value.trim();
          setCreateCategoryPathVisible(false);
          try {
            await categoriesApi.addCategory(pendingNewCategoryName, path || undefined);
            setCategory(pendingNewCategoryName);
            if (path) {
              touchOption('savePath');
              setSavePath(path);
            }
            showToast(t('toast.categoryAdded', { name: pendingNewCategoryName }), 'success');
          } catch {
            showToast(t('errors.failedToAddCategory'), 'error');
          }
        }}
      />

      <InputModal
        visible={createTagVisible}
        title={t('screens.addTorrent.createNewTag')}
        message={t('screens.addTorrent.enterTagName')}
        placeholder={t('screens.settings.tagName')}
        defaultValue=""
        keyboardType="default"
        onCancel={() => setCreateTagVisible(false)}
        onConfirm={async (value) => {
          const name = value.trim();
          if (!name) {
            showToast(t('errors.enterTagName'), 'error');
            return;
          }
          setCreateTagVisible(false);
          try {
            await tagsApi.createTags([name]);
            setTagValues((prev) => (prev.includes(name) ? prev : [...prev, name]));
            showToast(t('toast.tagCreated', { name }), 'success');
          } catch {
            showToast(t('errors.failedToCreateTag'), 'error');
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
  },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '600' },
  scrollView: { flex: 1 },
  scrollContent: { paddingBottom: spacing.xxl },
  section: { marginTop: spacing.lg, paddingHorizontal: spacing.lg },
  sectionHeader: { ...typography.label, marginBottom: spacing.sm, marginLeft: spacing.xs },
  card: { borderRadius: borderRadius.medium, overflow: 'hidden', ...shadows.card },
  separator: { height: 1, marginLeft: 50 },
  separatorFull: { height: 1, marginLeft: 0 },

  block: { padding: 16, gap: 8 },
  blockTight: { paddingHorizontal: 16, paddingTop: 0, paddingBottom: 16, gap: 8 },
  disabledBlock: { opacity: 0.5 },
  label: { ...typography.secondary, fontSize: 12 },
  input: {
    borderWidth: 0.5,
    borderRadius: borderRadius.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    ...typography.secondary,
  },
  textArea: {
    borderWidth: 0.5,
    borderRadius: borderRadius.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    minHeight: 86,
    ...typography.secondary,
  },
  hint: { ...typography.small, fontSize: 12 },

  fileListContainer: {
    borderWidth: 0.5,
    borderRadius: borderRadius.small,
    overflow: 'hidden',
  },
  fileListScroll: { maxHeight: 160 },
  fileListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  fileListRowText: { ...typography.bodyMedium, flex: 1 },

  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 0.5,
    borderRadius: borderRadius.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  pickerText: { ...typography.bodyMedium, flex: 1 },

  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    flexShrink: 1,
    marginRight: spacing.md,
  },
  settingLabel: { fontSize: 16, fontWeight: '500', flexShrink: 1 },
  infoIconButton: { flexShrink: 0 },
  pickerInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 0,
    maxWidth: 220,
  },
  pickerInlineText: { fontSize: 15, fontWeight: '500', flexShrink: 1 },

  primaryButton: {
    borderRadius: borderRadius.medium,
    paddingVertical: spacing.md,
    alignItems: 'center',
    ...shadows.card,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },

  tooltipOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  tooltipContainer: {
    borderRadius: borderRadius.large,
    padding: spacing.xl,
    maxWidth: 400,
    width: '100%',
    ...shadows.card,
  },
  tooltipHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  tooltipTitle: { fontSize: 20, fontWeight: '600' },
  tooltipText: { fontSize: 15, lineHeight: 22 },
  tooltipButton: {
    marginTop: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.medium,
    alignItems: 'center',
  },
  tooltipButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
});
