/**
 * search.tsx — Main "Search" tab.
 *
 * Visually mirrors the Torrents tab: same search row layout, same chip styling,
 * same sort dropdown, and the same surface card rows for results. Wraps
 * qBittorrent's /api/v2/search/* endpoints behind a clean, consistent UI.
 */
import { PaneLayout } from '@/context/PaneLayoutContext';
import { SPLIT_LIST_WIDTH, SPLIT_VIEW_MIN_WIDTH } from '@/constants/spacing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Switch,
  Linking,
  Share,
  Keyboard,
  TouchableWithoutFeedback,
  Animated,
  NativeSyntheticEvent,
  NativeScrollEvent,
  type ScrollViewInstance,
  type TextInputInstance,
  useWindowDimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useFocusEffect, useRouter, useNavigation, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { FocusAwareStatusBar } from '@/components/FocusAwareStatusBar';
import { SearchResultGroupRow } from '@/components/SearchResultGroupRow';
import { ActionMenu, ActionMenuItemDef } from '@/components/ActionMenu';
import { SearchCartModal } from '@/components/SearchCartModal';
import { EmptyState } from '@/components/EmptyState';
import { FilterChip } from '@/components/FilterChip';
import { SearchFilterPanel } from '@/components/SearchFilterPanel';
import { useApiFeatures } from '@/context/ApiVersionContext';
import { useServer } from '@/context/ServerContext';
import { useTheme } from '@/context/ThemeContext';
import { useLiquidGlass } from '@/context/LiquidGlassContext';
import { useReadableLayout, useTabBarInset, useTabBarSide } from '@/hooks/useReadableLayout';
import { GlassSurface, GlassWrap } from '@/components/GlassSurface';
import { GlassHeaderBackdrop } from '@/components/GlassHeaderBackdrop';
import { useToast } from '@/context/ToastContext';
import { useSearchCart } from '@/context/SearchCartContext';
import { useSearchJob } from '@/hooks/useSearchJob';
import { useSearchHashResolver } from '@/hooks/useSearchHashResolver';
import { searchApi } from '@/services/api/search';
import { torrentsApi } from '@/services/api/torrents';
import { storageService } from '@/services/storage';
import { prepareTrackerTopUp, tagNewlyDownloadedTorrent } from '@/services/search-tracker-topup';
import { clogWarn } from '@/services/connectivity-log';
import { SearchPlugin, SearchResult } from '@/types/api';
import { SearchInMode, SearchSortKey } from '@/types/preferences';
import { siteHost, resultTrackerLabel } from '@/utils/searchResult';
import {
  EMPTY_SEARCH_FILTER_DRAFT,
  getDefaultSearchFilterDraft,
  isDraftDirty,
  SearchFilterDraft,
  SearchFilterOptions,
  draftToFilterOptions,
  filterSearchResults,
  hasActiveFilters,
} from '@/utils/search-filters';
import {
  getAddTorrentDialogueVariant,
  getSearchAddOpensDialogue,
} from '@/utils/add-torrent-dialogue';
import { spacing, borderRadius } from '@/constants/spacing';
import { shadows } from '@/constants/shadows';
import { typography } from '@/constants/typography';
import { buttonStyles, buttonText } from '@/constants/buttons';
import { getErrorMessage } from '@/utils/error';
import { localizeErrorMessage } from '@/utils/localize-error';
import { haptics } from '@/utils/haptics';
import { compareByQuality } from '@/utils/video-quality';
import { compareByRelevance } from '@/utils/search-relevance';
import { SEARCH_DEFAULT_SORT_OPTIONS, SEARCH_SORT_OPTIONS } from '@/constants/searchSort';
import {
  orderPluginsWithPins,
  prunePinnedPlugins,
  togglePinnedPlugin,
} from '@/utils/search-plugins';
import { canAddPrimaryLink, getResultDownloader, planPluginUrlAdd } from '@/utils/search-download';
import {
  GroupAddPlan,
  SearchResultGroup,
  groupSearchResults,
  planGroupAdd,
  singletonGroups,
} from '@/utils/search-grouping';

const ALL = 'all';
const ENABLED = 'enabled';

type SortKey = SearchSortKey;
const SORT_OPTIONS = SEARCH_SORT_OPTIONS;

/** What a group add carries beyond the single result handed to the normal add path. */
interface GroupAddExtras {
  /** The row to show the spinner on, when that differs from `result.fileUrl` (a merged magnet). */
  pendingUrl?: string;
  /** Other sources' trackers to attach once the torrent exists (services/search-tracker-topup.ts). */
  trackerFollowUp?: GroupAddPlan['trackerFollowUp'];
}

/** Header row control height: capsule search field and round buttons (as Torrents). */
const HEADER_CONTROL_SIZE = 40;
/** Keeps the 40pt round buttons at a ≥44pt tap target. */
const HEADER_BUTTON_HIT_SLOP = { top: 2, bottom: 2, left: 2, right: 2 };

/**
 * Search tab. On wide windows (iPhone Duo unfolded, iPad) the search and its
 * results sit in a phone-width column on the left and the right side holds a
 * prompt, like the Torrents split view, instead of stretching one column
 * across the screen. The content keeps its place in the tree either way, so
 * folding / unfolding never resets a search.
 */
export default function SearchScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBarSide = useTabBarSide();
  const { colors } = useTheme();
  const { t } = useTranslation();
  // Idle: search on the left, a prompt on the right. Once a search runs, its
  // results take the full width (two columns).
  const [searchActive, setSearchActive] = useState(false);
  const split = !searchActive && width - insets.left - insets.right >= SPLIT_VIEW_MIN_WIDTH;
  const listWidth = SPLIT_LIST_WIDTH + insets.left;
  const leftPane = useMemo(
    () => (split ? { width: listWidth, insets: { ...insets, right: 0 }, tabBarSide } : null),
    [split, listWidth, insets, tabBarSide],
  );
  return (
    <View style={[styles.splitRow, { backgroundColor: colors.background }]}>
      <View style={split ? { width: listWidth } : styles.splitFill}>
        <PaneLayout pane={leftPane}>
          <SearchContent split={split} onSearchActiveChange={setSearchActive} />
        </PaneLayout>
      </View>
      {split && (
        <View
          style={[
            styles.splitFill,
            styles.splitDetail,
            { borderLeftColor: colors.surfaceOutline, paddingRight: insets.right },
          ]}
        >
          <EmptyState
            style={{ backgroundColor: colors.background }}
            icon="search-outline"
            title={t('screens.search.tipsTitle')}
            subtitle={t('screens.search.tipsBody')}
          />
        </View>
      )}
    </View>
  );
}

function SearchContent({
  split,
  onSearchActiveChange,
}: {
  split: boolean;
  onSearchActiveChange: (active: boolean) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const incomingParams = useLocalSearchParams<{ q?: string; ts?: string }>();
  const { isConnected } = useServer();
  const { features } = useApiFeatures();
  const { supportsFetchMetadataDownloader, supportsSearchDownloadTorrent } = features;
  const { isDark, colors } = useTheme();
  // tabBarInset: the floating glass tab bar's height (0 with the JS tab bar).
  // This screen runs under the glass bar, so the list, empty states and the
  // cart button are inset by it.
  const { enabled: glass } = useLiquidGlass();
  const tabBarInset = useTabBarInset();
  // Wide windows (iPhone Duo, iPad): the root view clears the side safe-area
  // insets (status island, side tab bar rail) and results sit in a readable
  // column. Both are no-ops on a regular iPhone in portrait.
  const readable = useReadableLayout();
  const { top: topInset } = useSafeAreaInsets();
  const cornerClearance = topInset < SCREEN_CORNER_CLEARANCE ? SCREEN_CORNER_CLEARANCE : 0;
  // Header controls sit in a centered column (like Safari's address bar in a
  // wide toolbar) so the search field doesn't stretch across a wide window.
  const headerGutter = Math.max(
    0,
    (readable.contentWidth + readable.gutter * 2 - SEARCH_HEADER_MAX_WIDTH) / 2,
  );
  const resultColumns = readable.contentWidth >= SEARCH_TWO_COLUMN_MIN_WIDTH ? 2 : 1;
  const { showToast } = useToast();
  const cart = useSearchCart();
  const [cartModalVisible, setCartModalVisible] = useState(false);
  const queryInputRef = useRef<TextInputInstance>(null);
  const activeTagPollsRef = useRef(new Set<AbortController>());

  // Scroll-to-collapse header, matching the Torrents tab's pattern: the
  // header floats absolutely above the list and slides off-screen on scroll
  // down, back in on scroll up (or near the top). headerHeight is measured
  // via onLayout rather than hardcoded like Torrents' — this header's height
  // varies a lot more (category/indexer rows and the sort dropdown are all
  // conditional), so a fixed guess would leave gaps or clip content.
  const [headerHeight, setHeaderHeight] = useState(0);
  const lastScrollY = useRef(0);
  const [headerTranslateY] = useState(() => new Animated.Value(0));
  const isHeaderVisible = useRef(true);
  const isAnimating = useRef(false);

  useEffect(() => {
    const polls = activeTagPollsRef.current;
    return () => {
      for (const controller of polls) {
        controller.abort();
      }
      polls.clear();
    };
  }, []);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const currentScrollY = event.nativeEvent.contentOffset.y;
      const scrollDifference = currentScrollY - lastScrollY.current;

      // Larger "hug the top" zone than a bare scroll-to-zero check, so the
      // header stays put through small bounces/overscroll near the top
      // instead of snapping open and shut.
      if (currentScrollY <= 30) {
        if (!isHeaderVisible.current) {
          isHeaderVisible.current = true;
          Animated.timing(headerTranslateY, {
            toValue: 0,
            duration: 250,
            useNativeDriver: true,
          }).start();
        }
        lastScrollY.current = currentScrollY;
        return;
      }

      // Middle ground between too twitchy (15 — collapsed on any incidental
      // touch drift) and too sluggish (40 — needed several cards of scroll
      // before reacting, since this compares per-event deltas which
      // scrollEventThrottle already batches).
      const minMovement = 22;
      if (Math.abs(scrollDifference) < minMovement || isAnimating.current) {
        lastScrollY.current = currentScrollY;
        return;
      }

      if (scrollDifference < -minMovement && !isHeaderVisible.current) {
        isAnimating.current = true;
        isHeaderVisible.current = true;
        Animated.timing(headerTranslateY, {
          toValue: 0,
          duration: 250,
          useNativeDriver: true,
        }).start(() => {
          isAnimating.current = false;
        });
      } else if (scrollDifference > minMovement && isHeaderVisible.current) {
        isAnimating.current = true;
        isHeaderVisible.current = false;
        Animated.timing(headerTranslateY, {
          toValue: -(headerHeight || 300),
          duration: 250,
          useNativeDriver: true,
        }).start(() => {
          isAnimating.current = false;
        });
      }

      lastScrollY.current = currentScrollY;
    },
    [headerHeight, headerTranslateY],
  );

  const { jobId, status, results, total, isLoading, error, start, stop, reset } = useSearchJob();
  useEffect(() => {
    onSearchActiveChange(jobId !== null);
  }, [jobId, onSearchActiveChange]);

  const [query, setQuery] = useState('');
  const [plugin, setPlugin] = useState<string>(ALL);
  const [category, setCategory] = useState<string>(ALL);
  const [selectedTrackers, setSelectedTrackers] = useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = useState<SortKey>('seeders');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [hideZeroSeeders, setHideZeroSeeders] = useState(false);
  // #267: collapse results that look like the same torrent into one row. On by
  // default (a stored `false` is restored at mount) — see utils/search-grouping.ts.
  const [groupDuplicates, setGroupDuplicates] = useState(true);
  // #266 filter panel. `searchInMode` is the persisted "Search in" default;
  // everything in `filterDraft` is session-only and resets on a new search.
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [searchInMode, setSearchInMode] = useState<SearchInMode>('everywhere');
  const [filterDraft, setFilterDraft] = useState<SearchFilterDraft>(EMPTY_SEARCH_FILTER_DRAFT);
  const [defaultMinSeeders, setDefaultMinSeeders] = useState(0);
  const seededMinSeedersRef = useRef(false);
  const defaultDraft = useMemo(
    () => getDefaultSearchFilterDraft(defaultMinSeeders),
    [defaultMinSeeders],
  );
  // What the open panel is editing. Nothing here touches the results until the
  // user taps Apply, which copies it into `filterDraft` / `searchInMode`.
  const [stagedDraft, setStagedDraft] = useState<SearchFilterDraft>(EMPTY_SEARCH_FILTER_DRAFT);
  const [stagedSearchIn, setStagedSearchIn] = useState<SearchInMode>('everywhere');
  // The pattern of the search whose results are on screen. "Names only"
  // matches against this rather than the live query box, so editing the box
  // after a search doesn't retroactively re-filter (or empty) the list.
  const [submittedPattern, setSubmittedPattern] = useState('');
  const pendingPatternRef = useRef('');
  // The pattern the filter box was last pre-filled with. Opening the filter
  // panel seeds the box with the current search once per search, so clearing
  // it afterwards stays cleared instead of snapping back on the next open.
  const prefilledPatternRef = useRef('');
  const [pendingAddUrl, setPendingAddUrl] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<SearchResult | null>(null);
  // The group behind the long-pressed row, when it has more than one source —
  // lets "Add now" add the whole group rather than just the row's primary.
  const [actionGroup, setActionGroup] = useState<SearchResultGroup | null>(null);

  // #283: persisted plugin `name` ids pinned to the front of the plugin chip
  // row. Tapping a chip's icon toggles its pin (see handleTogglePin).
  const [pinnedPlugins, setPinnedPlugins] = useState<string[]>([]);
  // Mirrors pinnedPlugins so back-to-back taps toggle from the latest list, not
  // from whatever the callback closed over before the re-render.
  const pinnedPluginsRef = useRef<string[]>([]);
  const pluginRowRef = useRef<ScrollViewInstance>(null);

  // pubDate is a qBit 5.0+ (WebAPI >= 2.11.0) field — hide the option on older
  // servers rather than offering a sort that silently does nothing.
  const visibleSortOptions = useMemo(
    () => SORT_OPTIONS.filter((opt) => opt.key !== 'date' || features.supportsSearchPubDate),
    [features.supportsSearchPubDate],
  );

  // Load remembered plugin/category/zero-seeder/grouping/search-in settings once at mount. The
  // query text itself is deliberately NOT restored — it should reset on a
  // fresh app launch, and React state already keeps it intact when just
  // switching tabs within the same running session (this screen stays
  // mounted, it doesn't remount).
  useEffect(() => {
    (async () => {
      try {
        const prefs = await storageService.getPreferences();
        if (prefs.lastSearchPlugin) setPlugin(prefs.lastSearchPlugin);
        if (prefs.lastSearchCategory) setCategory(prefs.lastSearchCategory);
        if (prefs.searchHideZeroSeeders) setHideZeroSeeders(true);
        // Absent means on (the default); only an explicit opt-out turns it off.
        if (prefs.searchGroupDuplicates === false) setGroupDuplicates(false);
        if (prefs.searchInMode === 'names') setSearchInMode('names');
        // #305: new searches (and "Clear filters") start from this minimum.
        // Read again on each load so a change in Settings applies to the next
        // search; the current draft is only seeded before the first search.
        const dms = prefs.searchDefaultMinSeeders;
        const minSeeders = typeof dms === 'number' && Number.isFinite(dms) && dms > 0 ? dms : 0;
        setDefaultMinSeeders(minSeeders);
        if (!seededMinSeedersRef.current) {
          seededMinSeedersRef.current = true;
          const seeded = getDefaultSearchFilterDraft(minSeeders);
          setFilterDraft((d) => (isDraftDirty(d) ? d : seeded));
          setStagedDraft((d) => (isDraftDirty(d) ? d : seeded));
        }
        const defaultSort = prefs.searchDefaultSort;
        if (defaultSort && SEARCH_DEFAULT_SORT_OPTIONS.some((opt) => opt.key === defaultSort)) {
          setSortBy(defaultSort);
        }
        if (Array.isArray(prefs.searchPinnedPlugins)) {
          pinnedPluginsRef.current = prefs.searchPinnedPlugins;
          setPinnedPlugins(prefs.searchPinnedPlugins);
        }
      } catch {
        // ignore — defaults are fine
      }
    })();
  }, []);

  // Re-tapping the already-active Search tab focuses the query input and
  // opens the keyboard. `tabPress` fires on this tab's own navigation
  // whenever its icon is tapped, whether switching to it or not — checking
  // isFocused() at that moment is what distinguishes "already here, tapped
  // again" (true) from "switching in from another tab" (false).
  useEffect(() => {
    // useNavigation()'s generic return type doesn't know about the
    // bottom-tabs navigator's "tabPress" event — narrow just enough to
    // register the listener without pulling in @react-navigation types
    // directly (expo-router discourages that as of SDK 56+).
    const tabsNavigation = navigation as unknown as {
      addListener: (event: 'tabPress', callback: () => void) => () => void;
    };
    const unsubscribe = tabsNavigation.addListener('tabPress', () => {
      if (navigation.isFocused()) {
        queryInputRef.current?.focus();
      }
    });
    return unsubscribe;
  }, [navigation]);

  // Native tabs mount this screen at connect. The first search-API call makes
  // qBittorrent start its search engine (python), which can stall the WebUI
  // briefly, so wait until the user actually opens Search.
  const [hasBeenFocused, setHasBeenFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setHasBeenFocused(true);
    }, []),
  );
  const pluginsQuery = useQuery<SearchPlugin[]>({
    queryKey: ['search', 'plugins'],
    queryFn: () => searchApi.getPlugins(),
    enabled: isConnected && hasBeenFocused,
    staleTime: 30_000,
    retry: 1,
  });

  const plugins = useMemo(() => pluginsQuery.data ?? [], [pluginsQuery.data]);
  // isPending (not isLoading): a query held back until focus is pending, not empty.
  const noPlugins = !pluginsQuery.isPending && plugins.length === 0;

  // Sorted plugin list with enabled ones first, used to build the chip row.
  const sortedPlugins = useMemo(() => {
    return [...plugins].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [plugins]);

  // #283 plugin pinning (`pinnedPlugins` state is declared with the other
  // state above). Only pins that are still installed count, so an uninstalled
  // plugin never shows a star or reorders the chips.
  const activePinnedPlugins = useMemo(
    () => prunePinnedPlugins(pinnedPlugins, plugins),
    [pinnedPlugins, plugins],
  );
  // Chip-row order: pinned plugins first, then the rest, each keeping the
  // enabled-then-name order. `sortedPlugins` itself stays unpinned for the
  // other consumers.
  const pinOrderedPlugins = useMemo(
    () => orderPluginsWithPins(sortedPlugins, activePinnedPlugins),
    [sortedPlugins, activePinnedPlugins],
  );

  // Tapping a plugin chip's icon pins/unpins that plugin. A newly pinned chip
  // jumps to the front of the row, so scroll back to the start to show where it
  // went (the row may have been scrolled to wherever the chip was).
  const handleTogglePin = useCallback(
    async (name: string) => {
      haptics.light();
      // Toggling also prunes uninstalled names so they don't pile up in storage.
      const next = togglePinnedPlugin(pinnedPluginsRef.current, name, plugins);
      pinnedPluginsRef.current = next;
      setPinnedPlugins(next);
      if (next.includes(name)) pluginRowRef.current?.scrollTo({ x: 0, animated: true });
      try {
        await storageService.updatePreferences({ searchPinnedPlugins: next });
      } catch (err: unknown) {
        // The in-memory pins still work; only persistence across launches is lost.
        clogWarn('SEARCH', `Failed to save pinned plugins preference: ${getErrorMessage(err)}`);
      }
    },
    [plugins],
  );

  // Categories supported by the currently selected plugin. When searching
  // across every plugin (ALL, or the legacy ENABLED value some users may
  // still have persisted), fall back to the union of every installed
  // plugin's categories, deduped by id — qBittorrent's category filter is
  // still valid to apply across plugins/indexers, it just isn't limited to
  // one plugin's specific list in that case.
  const categories = useMemo(() => {
    if (plugin === ALL || plugin === ENABLED) {
      const seen = new Map<string, { id: string; name: string }>();
      for (const p of plugins) {
        for (const c of p.supportedCategories) {
          if (c.id && c.id !== ALL && !seen.has(c.id)) {
            seen.set(c.id, c);
          }
        }
      }
      return [...seen.values()];
    }
    const selected = plugins.find((p) => p.name === plugin);
    return selected?.supportedCategories.filter((c) => c.id && c.id !== ALL) || [];
  }, [plugin, plugins]);

  // Aggregator/bridge plugins (Prowlarr, Jackett) proxy every result through
  // one qBittorrent plugin entry, so siteUrl is identical across the whole
  // batch — in that case the real per-result indexer name lives in a
  // bracketed tag in the title instead (see resultTrackerLabel).
  //
  // LATCHED for the lifetime of a search: once a batch looks aggregated it
  // stays aggregated even if a later poll adds a result from a second host
  // (e.g. a direct plugin alongside Prowlarr). Flipping mid-search would
  // relabel every chip from bracket-tag to hostname, orphaning any labels
  // the user already selected in selectedTrackers and silently filtering
  // out everything. Non-aggregated results without a bracket tag still fall
  // back to their hostname label inside resultTrackerLabel, so latching
  // stays correct for mixed batches. Reset alongside selectedTrackers on
  // each new search (handleSubmit / onClearQuery).
  const [isAggregatedSource, setIsAggregatedSource] = useState(false);
  useEffect(() => {
    if (isAggregatedSource || results.length < 2) return;
    const hosts = new Set(results.map((r) => siteHost(r.siteUrl)).filter(Boolean));
    if (hosts.size <= 1) setIsAggregatedSource(true);
  }, [results, isAggregatedSource]);

  // Tracker chips derived from whatever results have come back so far — this
  // naturally grows as more plugins/indexers report in during a running
  // search, since it's recomputed from `results` on every poll tick.
  const availableTrackers = useMemo(() => {
    const labels = new Set<string>();
    for (const r of results) {
      const label = resultTrackerLabel(r, isAggregatedSource);
      if (label) labels.add(label);
    }
    return [...labels].sort((a, b) => a.localeCompare(b));
  }, [results, isAggregatedSource]);

  const toggleTracker = useCallback((host: string) => {
    haptics.light();
    setSelectedTrackers((prev) => {
      const next = new Set(prev);
      if (next.has(host)) {
        next.delete(host);
      } else {
        next.add(host);
      }
      return next;
    });
  }, []);

  // Everything the #266 filter panel contributes, as `filterSearchResults`
  // options: the "names only" scope (against the submitted pattern, not the
  // live query box) plus the session-only text/seeders/size filters.
  const contentFilterOptions = useMemo<SearchFilterOptions>(
    () => ({
      nameTerms: searchInMode === 'names' ? submittedPattern : undefined,
      ...draftToFilterOptions(filterDraft),
    }),
    [searchInMode, submittedPattern, filterDraft],
  );
  // The funnel button shows an "active" dot only while something is actually
  // filtering the results. A saved "names only" scope with no search to apply
  // it to filters nothing, so it doesn't light the dot.
  const filtersActive = hasActiveFilters(contentFilterOptions);

  // Filter, group, then sort, the live results client-side; qBittorrent's search
  // API does none of it. Pipeline: dedupe → tracker chips → panel filters (#266) →
  // hide zero seeders (#270) → group duplicates (#267) → sort. De-duplicate by
  // fileUrl first so every result lands in exactly one list row. Grouping runs
  // AFTER filtering (a filtered-out copy never shows up as a source) and BEFORE
  // sorting (each group sorts by its primary — the member with the most seeders).
  const filteredResults = useMemo(() => {
    const seenUrls = new Set<string>();
    const deduped = results.filter((r) => {
      if (seenUrls.has(r.fileUrl)) return false;
      seenUrls.add(r.fileUrl);
      return true;
    });
    // Empty selection means "no tracker filter" — show everything.
    const trackerFiltered =
      selectedTrackers.size === 0
        ? deduped
        : deduped.filter((r) => selectedTrackers.has(resultTrackerLabel(r, isAggregatedSource)));
    return filterSearchResults(trackerFiltered, { ...contentFilterOptions, hideZeroSeeders });
  }, [results, selectedTrackers, isAggregatedSource, hideZeroSeeders, contentFilterOptions]);

  // Info hashes the server confirmed for results that look like duplicates
  // (qBit 5.2+ only; a no-op elsewhere — those fall back to the name+size guess).
  const resolvedHashes = useSearchHashResolver({
    results: filteredResults,
    jobId,
    enabled: groupDuplicates,
    features,
    isAggregatedSource,
  });

  // One entry per list row. With grouping off every result is a group of one,
  // so the list is exactly the sorted, filtered results as before.
  const listItems = useMemo<SearchResultGroup[]>(() => {
    const items = groupDuplicates
      ? groupSearchResults(filteredResults, resolvedHashes)
      : singletonGroups(filteredResults);
    items.sort((groupA, groupB) => {
      const a = groupA.primary;
      const b = groupB.primary;
      if (sortBy === 'relevance') return compareByRelevance(a, b, submittedPattern);
      // Quality (#268) keeps unknown-quality results last in BOTH directions,
      // so it can't use the negate-for-desc scheme below.
      if (sortBy === 'quality') return compareByQuality(a, b, sortDirection);
      let cmp = 0;
      switch (sortBy) {
        case 'seeders':
          cmp = (a.nbSeeders ?? 0) - (b.nbSeeders ?? 0);
          break;
        case 'leechers':
          cmp = (a.nbLeechers ?? 0) - (b.nbLeechers ?? 0);
          break;
        case 'size':
          cmp = (a.fileSize ?? 0) - (b.fileSize ?? 0);
          break;
        case 'name':
          cmp = (a.fileName || '').localeCompare(b.fileName || '');
          break;
        case 'date': {
          // qBittorrent always sends pubDate, using -1 as the "plugin didn't
          // report one" sentinel (same convention as nbLeechers) — never
          // actually absent. Normalize any non-positive value to 0 so
          // unknown dates group together instead of comparing as -1.
          const aDate = a.pubDate && a.pubDate > 0 ? a.pubDate : 0;
          const bDate = b.pubDate && b.pubDate > 0 ? b.pubDate : 0;
          cmp = aDate - bDate;
          break;
        }
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });
    return items;
  }, [filteredResults, groupDuplicates, resolvedHashes, sortBy, sortDirection, submittedPattern]);

  // Header count: `total` is the server's raw count; with zero-seeder or panel
  // filters, subtract the loaded results they hide. (Computed from
  // `results` rather than the list so the tracker filter keeps not affecting it,
  // and counting every result, not rows, so grouping doesn't change it.)
  const visibleTotal = useMemo(() => {
    const hidden =
      results.length -
      filterSearchResults(results, { ...contentFilterOptions, hideZeroSeeders }).length;
    return Math.max(0, total - hidden);
  }, [results, total, hideZeroSeeders, contentFilterOptions]);

  const handleToggleHideZeroSeeders = useCallback(async (value: boolean) => {
    haptics.light();
    setHideZeroSeeders(value);
    try {
      await storageService.updatePreferences({ searchHideZeroSeeders: value });
    } catch (err: unknown) {
      // The in-memory toggle still works; only persistence across launches is lost.
      clogWarn('SEARCH', `Failed to save hide-zero-seeders preference: ${getErrorMessage(err)}`);
    }
  }, []);

  const handleToggleGroupDuplicates = useCallback(async (value: boolean) => {
    haptics.light();
    setGroupDuplicates(value);
    try {
      await storageService.updatePreferences({ searchGroupDuplicates: value });
    } catch (err: unknown) {
      // The in-memory toggle still works; only persistence across launches is lost.
      clogWarn('SEARCH', `Failed to save group-duplicates preference: ${getErrorMessage(err)}`);
    }
  }, []);

  const handleSearchInChange = useCallback(async (mode: SearchInMode) => {
    haptics.light();
    setSearchInMode(mode);
    try {
      await storageService.updatePreferences({ searchInMode: mode });
    } catch (err: unknown) {
      // The in-memory choice still works; only persistence across launches is lost.
      clogWarn('SEARCH', `Failed to save search-in preference: ${getErrorMessage(err)}`);
    }
  }, []);

  const patchStagedDraft = useCallback((patch: Partial<SearchFilterDraft>) => {
    setStagedDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  // Panel's "Clear filters": resets everything — the staged fields, what is
  // currently applied, and the "Search in" scope — right away, so the results
  // and the funnel's active dot never disagree with an empty-looking panel.
  const handleClearPanel = useCallback(() => {
    haptics.light();
    setStagedDraft(defaultDraft);
    setStagedSearchIn('everywhere');
    setFilterDraft(defaultDraft);
    // Deliberately emptied for this search — don't re-seed the box on next open.
    prefilledPatternRef.current = submittedPattern;
    if (searchInMode !== 'everywhere') void handleSearchInChange('everywhere');
  }, [submittedPattern, searchInMode, handleSearchInChange, defaultDraft]);

  const handleClearFilters = useCallback(() => {
    haptics.light();
    setFilterDraft(defaultDraft);
  }, [defaultDraft]);

  // Closing without Apply discards whatever was staged.
  const closeFilterPanel = useCallback(() => {
    Keyboard.dismiss();
    setShowFilterPanel(false);
  }, []);

  const handleApplyFilters = useCallback(() => {
    haptics.light();
    setFilterDraft(stagedDraft);
    // The box was seeded (or deliberately emptied) for this search — don't
    // seed it again on the next open.
    prefilledPatternRef.current = submittedPattern;
    if (stagedSearchIn !== searchInMode) void handleSearchInChange(stagedSearchIn);
    closeFilterPanel();
  }, [
    stagedDraft,
    stagedSearchIn,
    searchInMode,
    submittedPattern,
    handleSearchInChange,
    closeFilterPanel,
  ]);

  // The FlatList unmounts whenever the (filtered) result set is empty — the
  // empty state has no scrollable surface, so no onScroll event could ever
  // fire to bring a collapsed header back. Restore it explicitly here, or a
  // filter that matches nothing leaves the search bar and every filter chip
  // stranded off-screen with no way to recover.
  useEffect(() => {
    if (listItems.length === 0 && !isHeaderVisible.current) {
      isHeaderVisible.current = true;
      lastScrollY.current = 0;
      Animated.timing(headerTranslateY, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }).start();
    }
  }, [listItems.length, headerTranslateY]);

  // ────────────────────────────────────────────────── actions ──────────────

  const runSearch = useCallback(
    async (pattern: string) => {
      if (!pattern) return;
      if (!isConnected) {
        showToast(t('toast.notConnected'), 'error');
        return;
      }
      // Dismiss the keyboard so results have full screen space.
      Keyboard.dismiss();
      haptics.medium();
      try {
        setSelectedTrackers(new Set());
        // Filters belong to one result set; the persisted "Search in" scope stays.
        setFilterDraft(defaultDraft);
        prefilledPatternRef.current = '';
        setIsAggregatedSource(false);
        // Adopted once the new job's id lands (see the jobId effect below), so
        // the previous results keep matching their own pattern until then.
        pendingPatternRef.current = pattern;
        await start(pattern, plugin, category);
        await storageService.updatePreferences({
          lastSearchPlugin: plugin,
          lastSearchCategory: category,
        });
      } catch (err: unknown) {
        showToast(getErrorMessage(err), 'error');
      }
    },
    [category, defaultDraft, isConnected, plugin, showToast, start, t],
  );

  const handleSubmit = useCallback(() => runSearch(query.trim()), [query, runSearch]);

  // A new job id means `start` succeeded; only then does the pattern it was
  // started with become the one "names only" filters against. (`start` reports
  // failure through `error` rather than throwing, and the first results fetch
  // is awaited inside it, so setting this any other way either misfilters the
  // old results after a failed start or the new ones for a render.)
  useEffect(() => {
    if (jobId !== null) setSubmittedPattern(pendingPatternRef.current);
  }, [jobId]);

  // Cross-tab handoff: e.g. RSS article "Search for This" navigates here with
  // ?q=<title>&ts=<nonce> to pre-fill and immediately run a search. Guarded by
  // a ref (not state) so each handoff fires exactly once, even though this
  // screen stays mounted across tab switches rather than remounting. The guard
  // keys on the `ts` nonce (when present) so re-sending the same title still
  // re-runs the search; a bare deep link without `ts` falls back to the query
  // itself. Params are normalized because useLocalSearchParams can yield
  // string[] at runtime (e.g. a deep link repeating ?q=).
  const handledIncomingQuery = useRef<string | null>(null);
  useEffect(() => {
    const firstParam = (value: string | string[] | undefined): string | undefined =>
      Array.isArray(value) ? value[0] : value;
    const incomingQuery = firstParam(incomingParams.q);
    if (!incomingQuery) return;
    const handoffKey = firstParam(incomingParams.ts) ?? incomingQuery;
    if (handledIncomingQuery.current === handoffKey) return;
    handledIncomingQuery.current = handoffKey;
    setQuery(incomingQuery);
    void runSearch(incomingQuery.trim());
  }, [incomingParams.q, incomingParams.ts, runSearch]);

  // Route hook errors through the toast system to avoid duplicate UI.
  useEffect(() => {
    if (!error) return;
    if (/409|conflict/i.test(error)) {
      showToast(t('screens.search.serverBusy'), 'error');
    } else if (/404|endpoint not found/i.test(error)) {
      // The search job expired or was cleaned up server-side — apiClient
      // rewrites 404s into an "Endpoint not found: <url>" message with no
      // literal status code in it, so match that text too, not just "404".
      void reset();
    } else {
      showToast(error, 'error');
    }
  }, [error, reset, showToast, t]);

  // Toast once when a search naturally finishes (Running -> Stopped with
  // results). Tracking the previous status avoids re-firing while status
  // stays 'Stopped', and a manual reset() sets status back to null rather
  // than 'Stopped', so it doesn't trigger this. Skipped when total is 0 —
  // the empty state already communicates "no results" without a toast on
  // top of it.
  const prevStatusRef = useRef<typeof status>(null);
  useEffect(() => {
    if (prevStatusRef.current === 'Running' && status === 'Stopped' && total > 0) {
      showToast(t('screens.search.foundCount', { count: total }), 'success');
    }
    prevStatusRef.current = status;
  }, [status, total, showToast, t]);

  // The escape hatch behind the new searchAddOpensDialogue pref (#217) and
  // the long-press action sheet's "Add now" item — unchanged from before the
  // cart/dialogue feature. Plugin-resolved results (getResultDownloader) go
  // through their plugin here, and the dialogue and cart checkout do the same
  // (#284): the dialogue gets the plugin as the `sourcePlugin` route param, the
  // cart item carries it as `downloader`.
  //
  // `extras` is only ever passed when adding a whole group (#267); for a single
  // result it is absent and nothing below changes.
  const instantAddResult = useCallback(
    async (result: SearchResult, extras?: GroupAddExtras) => {
      if (!result.fileUrl) return;
      setPendingAddUrl(extras?.pendingUrl ?? result.fileUrl);
      try {
        const prefs = await storageService.getPreferences();
        const trackerTag = prefs.autoCategorizeByTracker
          ? resultTrackerLabel(result, isAggregatedSource)
          : '';
        // Checked BEFORE the add, so a torrent the client already had is never
        // mistaken for the one we are about to add.
        const startTrackerTopUp = extras?.trackerFollowUp
          ? await prepareTrackerTopUp(extras.trackerFollowUp, activeTagPollsRef.current)
          : null;

        // Non-magnet result URLs from direct tracker plugins often need the
        // plugin's context to resolve (login cookies, magnet extraction from
        // an HTML page, …), so the owning plugin has to fetch them server-side,
        // the way qBittorrent's own WebUI adds results (getResultDownloader
        // says which plugin, and also why aggregator URLs are the exception).
        // torrents/add can name the plugin itself on WebAPI ≥ 2.13.1;
        // search/downloadTorrent does the same on 5.0–5.1.
        const downloader = getResultDownloader(result);
        const plan = planPluginUrlAdd(downloader, {
          supportsFetchMetadataDownloader,
          supportsSearchDownloadTorrent,
        });
        if (plan === 'addWithDownloader') {
          // Tags are an add option here, so no background tagging is needed.
          await torrentsApi.addTorrent(result.fileUrl, {
            tags: trackerTag ? [trackerTag] : undefined,
            downloader,
          });
        } else if (plan === 'searchDownloadTorrent' && downloader) {
          await searchApi.downloadTorrent(result.fileUrl, downloader);
          // search/downloadTorrent never reports which torrent it added — tag
          // it in the background, best-effort, once it shows up by name.
          if (trackerTag) {
            const controller = new AbortController();
            activeTagPollsRef.current.add(controller);
            void tagNewlyDownloadedTorrent(result.fileName, trackerTag, controller.signal).finally(
              () => {
                activeTagPollsRef.current.delete(controller);
              },
            );
          }
        } else {
          await torrentsApi.addTorrent(
            result.fileUrl,
            trackerTag ? { tags: [trackerTag] } : undefined,
          );
        }
        startTrackerTopUp?.();
        haptics.success();
        showToast(t('screens.search.addedToast'), 'success');
      } catch (err: unknown) {
        haptics.error();
        showToast(localizeErrorMessage(getErrorMessage(err), t), 'error');
      } finally {
        setPendingAddUrl(null);
      }
    },
    [
      supportsFetchMetadataDownloader,
      supportsSearchDownloadTorrent,
      isAggregatedSource,
      showToast,
      t,
    ],
  );

  // + button handler (#217). Gated by searchAddOpensDialogue (default true):
  // opens the add-torrent dialogue pre-filled with this one result instead of
  // instantly adding, honoring the user's useFullAddTorrentDialogue variant
  // choice the same way the existing magnet-deep-link handoff does. Falls
  // back to instantAddResult if preferences can't be read or navigation
  // fails, so a storage hiccup never leaves the + button doing nothing.
  //
  // For a group (#267) `result.fileUrl` may be a merged magnet carrying every
  // source's trackers, and `extras.trackerFollowUp` asks for the other sources'
  // trackers to be attached once the torrent exists. The follow-up waits for the
  // torrent by ID, so it works the same whether the add happens instantly or
  // after the user finishes the dialogue; if they abandon it, the wait just ends.
  const handleAddResult = useCallback(
    async (result: SearchResult, extras?: GroupAddExtras) => {
      if (!result.fileUrl) return;
      try {
        const prefs = await storageService.getPreferences();
        if (!getSearchAddOpensDialogue(prefs)) {
          await instantAddResult(result, extras);
          return;
        }
        const variant = getAddTorrentDialogueVariant(prefs);
        const startTrackerTopUp = extras?.trackerFollowUp
          ? await prepareTrackerTopUp(extras.trackerFollowUp, activeTagPollsRef.current)
          : null;
        // A plugin-resolved link (HTML page, cookie-gated download, …) must be
        // fetched by its plugin or the add silently does nothing (#284). The dialog
        // gets the plugin alongside the URL; a merged group magnet needs none.
        const sourcePlugin = getResultDownloader(result);
        const params = sourcePlugin
          ? { sourceUrl: result.fileUrl, sourcePlugin }
          : { sourceUrl: result.fileUrl };
        if (variant === 'full') {
          router.push({ pathname: '/torrents/add', params });
        } else {
          router.push({ pathname: '/', params });
        }
        startTrackerTopUp?.();
      } catch {
        await instantAddResult(result, extras);
      }
    },
    [instantAddResult, router],
  );

  // `keepsOptions`: the user gets to pick add options (dialogue, cart).
  const planGroup = useCallback(
    (group: SearchResultGroup, keepsOptions: boolean) =>
      planGroupAdd(
        group,
        resolvedHashes,
        canAddPrimaryLink(
          getResultDownloader(group.primary),
          { supportsFetchMetadataDownloader, supportsSearchDownloadTorrent },
          keepsOptions,
        ),
      ),
    [resolvedHashes, supportsFetchMetadataDownloader, supportsSearchDownloadTorrent],
  );

  // + on a grouped row (#267): add every source of the torrent at once — see
  // planGroupAdd for what that means for magnets vs .torrent links.
  const handleAddGroup = useCallback(
    async (group: SearchResultGroup) => {
      const opensDialogue = await storageService
        .getPreferences()
        .then(getSearchAddOpensDialogue)
        .catch(() => true);
      const plan = planGroup(group, opensDialogue);
      await handleAddResult(plan.result, {
        pendingUrl: group.primary.fileUrl,
        trackerFollowUp: plan.trackerFollowUp,
      });
    },
    [handleAddResult, planGroup],
  );

  // "Add now" in the long-press sheet of a grouped row: same, without the dialogue.
  const instantAddGroup = useCallback(
    async (group: SearchResultGroup) => {
      const plan = planGroup(group, false);
      await instantAddResult(plan.result, {
        pendingUrl: group.primary.fileUrl,
        trackerFollowUp: plan.trackerFollowUp,
      });
    },
    [instantAddResult, planGroup],
  );

  const handleToggleCart = useCallback(
    (result: SearchResult) => {
      if (!result.fileUrl) return;
      cart.toggle({
        fileUrl: result.fileUrl,
        fileName: result.fileName,
        fileSize: result.fileSize,
        nbSeeders: result.nbSeeders ?? 0,
        indexerLabel: resultTrackerLabel(result, isAggregatedSource),
        downloader: getResultDownloader(result),
      });
    },
    [cart, isAggregatedSource],
  );

  // Cart button on a grouped row: queue every source, as + does (#343). Keyed by
  // the primary's link, so the button still shows and toggles its own state.
  const handleToggleCartGroup = useCallback(
    (group: SearchResultGroup) => {
      const { primary } = group;
      if (!primary.fileUrl) return;
      const plan = planGroup(group, true);
      cart.toggle({
        fileUrl: primary.fileUrl,
        fileName: primary.fileName,
        fileSize: primary.fileSize,
        nbSeeders: primary.nbSeeders ?? 0,
        indexerLabel: resultTrackerLabel(primary, isAggregatedSource),
        downloader: getResultDownloader(plan.result),
        sourceCount: group.sourceCount,
        addUrl: plan.result.fileUrl,
        trackerFollowUp: plan.trackerFollowUp,
      });
    },
    [cart, isAggregatedSource, planGroup],
  );

  const handleLongPressResult = useCallback((result: SearchResult, group?: SearchResultGroup) => {
    haptics.medium();
    setActionResult(result);
    setActionGroup(group ?? null);
  }, []);

  const handleOpenLink = useCallback(
    async (url: string | undefined) => {
      if (!url) return;
      try {
        await Linking.openURL(url);
      } catch {
        showToast(getErrorMessage(new Error('Cannot open link')), 'error');
      }
    },
    [showToast],
  );

  const handleCopyUrl = useCallback(
    async (url: string | undefined) => {
      if (!url) return;
      try {
        await Clipboard.setStringAsync(url);
        haptics.light();
        showToast(t('screens.search.linkCopied'), 'success');
      } catch {
        // ignore — clipboard write rarely fails
      }
    },
    [showToast, t],
  );

  const handleShareUrl = useCallback(async (url: string | undefined) => {
    if (!url) return;
    try {
      await Share.share({ message: url });
    } catch {
      // user dismissed share sheet
    }
  }, []);

  const handleOpenPlugins = useCallback(() => {
    router.push('/search/plugins');
  }, [router]);

  const onClearQuery = () => {
    setQuery('');
    setSelectedTrackers(new Set());
    setFilterDraft(EMPTY_SEARCH_FILTER_DRAFT);
    prefilledPatternRef.current = '';
    setIsAggregatedSource(false);
    if (jobId !== null) void reset();
  };

  // Long-press action sheet items
  const actionItems: ActionMenuItemDef[] = useMemo(() => {
    if (!actionResult) return [];
    const resultInCart = cart.has(actionResult.fileUrl);
    const items: ActionMenuItemDef[] = [
      {
        label: t('screens.search.addNow'),
        icon: 'add-circle-outline',
        onPress: () =>
          void (actionGroup ? instantAddGroup(actionGroup) : instantAddResult(actionResult)),
      },
      {
        label: resultInCart ? t('screens.search.removeFromCart') : t('screens.search.addToCart'),
        icon: resultInCart ? 'cart' : 'cart-outline',
        onPress: () =>
          actionGroup ? handleToggleCartGroup(actionGroup) : handleToggleCart(actionResult),
      },
    ];
    if (actionResult.descrLink) {
      items.push({
        label: t('screens.search.openDescription'),
        icon: 'document-text-outline',
        onPress: () => void handleOpenLink(actionResult.descrLink),
      });
    }
    if (actionResult.siteUrl) {
      items.push({
        label: t('screens.search.openSite'),
        icon: 'globe-outline',
        onPress: () => void handleOpenLink(actionResult.siteUrl),
      });
    }
    if (actionResult.fileUrl) {
      items.push({
        label: t('screens.search.copyLink'),
        icon: 'copy-outline',
        onPress: () => void handleCopyUrl(actionResult.fileUrl),
      });
      items.push({
        label: t('screens.search.shareLink'),
        icon: 'share-outline',
        onPress: () => void handleShareUrl(actionResult.fileUrl),
      });
    }
    return items;
  }, [
    actionResult,
    actionGroup,
    cart,
    handleToggleCart,
    handleToggleCartGroup,
    instantAddResult,
    instantAddGroup,
    handleCopyUrl,
    handleOpenLink,
    handleShareUrl,
    t,
  ]);

  // ────────────────────────────────────────────────── chip data ───────────

  type PluginChip = {
    key: string;
    label: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    /** Plugin chips show a filled star when pinned, an outline star when not; "All plugins" is never pinnable. */
    pinned?: boolean;
  };

  const pluginChips: PluginChip[] = useMemo(() => {
    const chips: PluginChip[] = [{ key: ALL, label: t('screens.search.allPlugins'), icon: 'apps' }];
    const pinnedSet = new Set(activePinnedPlugins);
    // `pinOrderedPlugins` already puts pinned plugins first, right after "All plugins".
    for (const p of pinOrderedPlugins) {
      chips.push({
        key: p.name,
        label: p.enabled ? p.fullName : `${p.fullName} (${t('common.disabled')})`,
        // Outline = tap to pin, filled = pinned (tap to unpin).
        icon: pinnedSet.has(p.name) ? 'star' : 'star-outline',
        pinned: pinnedSet.has(p.name),
      });
    }
    return chips;
  }, [pinOrderedPlugins, activePinnedPlugins, t]);

  // ────────────────────────────────────────────────── empty states ────────

  const renderEmptyState = () => {
    if (!isConnected) {
      return (
        <EmptyState
          style={{ backgroundColor: colors.background }}
          icon="cloud-offline-outline"
          title={t('toast.notConnected')}
        />
      );
    }
    if (pluginsQuery.isLoading) {
      return (
        <View style={[styles.center, { backgroundColor: colors.background }]}>
          <ActivityIndicator color={colors.primary} />
        </View>
      );
    }
    if (noPlugins) {
      return (
        <EmptyState
          style={{ backgroundColor: colors.background }}
          icon="extension-puzzle-outline"
          title={t('screens.search.noPluginsTitle')}
          subtitle={t('screens.search.noPluginsSubtitle')}
          actionLabel={t('screens.search.installPlugins')}
          actionIcon="add"
          onAction={handleOpenPlugins}
        />
      );
    }
    if (jobId === null) {
      // Split view: the right side already shows this prompt.
      if (split) return null;
      return (
        <EmptyState
          style={{ backgroundColor: colors.background }}
          icon="search-outline"
          title={t('screens.search.tipsTitle')}
          subtitle={t('screens.search.tipsBody')}
        />
      );
    }
    if (results.length > 0) {
      // Raw results exist but the pipeline (see filteredResults) emptied the
      // list. Blame the first stage that eliminates everything, in pipeline
      // order, so the empty state names the filter the user can actually undo.
      const trackerFiltered =
        selectedTrackers.size === 0
          ? results
          : results.filter((r) => selectedTrackers.has(resultTrackerLabel(r, isAggregatedSource)));
      if (trackerFiltered.length === 0) {
        return (
          <EmptyState
            style={{ backgroundColor: colors.background }}
            icon="funnel-outline"
            title={t('screens.search.noTrackerResults')}
            actionLabel={t('screens.search.allTrackers')}
            actionIcon="close-circle-outline"
            onAction={() => setSelectedTrackers(new Set())}
          />
        );
      }
      const panelFiltered = filterSearchResults(trackerFiltered, contentFilterOptions);
      if (panelFiltered.length === 0 && hasActiveFilters(contentFilterOptions)) {
        // Clear whatever the user typed; if only the saved "names only" scope
        // is left doing the filtering, relax that instead (an explicit tap,
        // so persisting the change is what they asked for).
        const hasDraftFilters = hasActiveFilters({ ...contentFilterOptions, nameTerms: undefined });
        return (
          <EmptyState
            style={{ backgroundColor: colors.background }}
            icon="funnel-outline"
            title={t('screens.search.noFilterResults')}
            actionLabel={t('screens.search.clearFilters')}
            actionIcon="close-circle-outline"
            onAction={() =>
              hasDraftFilters ? handleClearFilters() : void handleSearchInChange('everywhere')
            }
          />
        );
      }
      if (hideZeroSeeders && filterSearchResults(panelFiltered, { hideZeroSeeders }).length === 0) {
        return (
          <EmptyState
            style={{ backgroundColor: colors.background }}
            icon="eye-off-outline"
            title={t('screens.search.allResultsZeroSeeders')}
            actionLabel={t('screens.search.showAllResults')}
            actionIcon="eye-outline"
            onAction={() => void handleToggleHideZeroSeeders(false)}
          />
        );
      }
    }
    if (status === 'Stopped' && total === 0) {
      return (
        <EmptyState
          style={{ backgroundColor: colors.background }}
          icon="file-tray-outline"
          title={t('screens.search.noResults')}
        />
      );
    }
    if (status === 'Running' && results.length === 0) {
      return (
        <View style={[styles.center, { backgroundColor: colors.background }]}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text
            style={[styles.emptySubtitle, { color: colors.textSecondary, marginTop: spacing.md }]}
          >
            {t('screens.search.runningInitial')}
          </Text>
        </View>
      );
    }
    return null;
  };

  // ────────────────────────────────────────────────── markup ──────────────

  return (
    <>
      <FocusAwareStatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Header: search row + filter chip rows + status + sort dropdown.
            Floats absolutely above the list and slides away on scroll (see
            handleScroll). Wrapping in TouchableWithoutFeedback lets the user
            tap any empty area in the header (gap between chips, status
            banner, etc.) to dismiss the keyboard without stealing taps from
            the controls. */}
        <Animated.View
          style={[
            styles.headerContainer,
            // Full width (glass under the Duo's status island); controls inset.
            readable.sidePaddingStyle,
            { transform: [{ translateY: headerTranslateY }] },
          ]}
          onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        >
          <GlassHeaderBackdrop />
          <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
            <View
              style={[
                styles.searchCard,
                // iPhone Duo unfolded: almost no top inset (the clock sits in
                // the side column), so the first row would run into the
                // screen's rounded corner. Pad clear of the curve.
                cornerClearance > 0 && { paddingTop: cornerClearance },
                (cornerClearance > 0 || headerGutter > 0) && {
                  paddingLeft: Math.max(cornerClearance, headerGutter),
                  paddingRight: Math.max(spacing.xs + spacing.xs / 2, headerGutter),
                },
                // Wide windows: keep the controls in the same centered column as
                // the results instead of stretching across the whole screen.
                { backgroundColor: glass ? 'transparent' : colors.background },
              ]}
            >
              {/* Search row: [42x42 plugins button] [search input] [42x42 submit] */}
              <View style={styles.searchRow}>
                <GlassWrap enabled={glass} interactive style={styles.iconButton}>
                  <TouchableOpacity
                    style={[
                      glass ? styles.glassButtonFill : styles.iconButton,
                      {
                        backgroundColor: showSortMenu
                          ? colors.primaryOpac
                          : glass
                            ? 'transparent'
                            : colors.background,
                        borderColor: colors.surfaceOutline,
                      },
                    ]}
                    onPress={() => {
                      haptics.light();
                      // Only one of the sort menu / filter panel is open at a time.
                      setShowFilterPanel(false);
                      setShowSortMenu(!showSortMenu);
                    }}
                    activeOpacity={0.7}
                    accessibilityLabel={t('screens.settings.sortBy')}
                    hitSlop={HEADER_BUTTON_HIT_SLOP}
                  >
                    <Ionicons
                      name="swap-vertical"
                      size={18}
                      color={showSortMenu ? colors.primary : colors.text}
                    />
                  </TouchableOpacity>
                </GlassWrap>

                <GlassWrap enabled={glass} interactive style={styles.iconButton}>
                  <TouchableOpacity
                    style={[
                      glass ? styles.glassButtonFill : styles.iconButton,
                      {
                        backgroundColor: showFilterPanel
                          ? colors.primaryOpac
                          : glass
                            ? 'transparent'
                            : colors.background,
                        borderColor: colors.surfaceOutline,
                      },
                    ]}
                    onPress={() => {
                      haptics.light();
                      setShowSortMenu(false);
                      if (showFilterPanel) {
                        closeFilterPanel();
                      } else {
                        // Stage a copy of the applied filters. The filter box is
                        // seeded with the current search the first time the panel
                        // opens for it; the user refines from there and taps Apply.
                        const seed =
                          submittedPattern &&
                          prefilledPatternRef.current !== submittedPattern &&
                          filterDraft.filterText === ''
                            ? submittedPattern
                            : filterDraft.filterText;
                        setStagedDraft({ ...filterDraft, filterText: seed });
                        setStagedSearchIn(searchInMode);
                        setShowFilterPanel(true);
                      }
                    }}
                    activeOpacity={0.7}
                    accessibilityLabel={t('screens.search.filterResults')}
                    hitSlop={HEADER_BUTTON_HIT_SLOP}
                    accessibilityState={{ expanded: showFilterPanel, selected: filtersActive }}
                  >
                    <Ionicons
                      name={filtersActive || showFilterPanel ? 'funnel' : 'funnel-outline'}
                      size={18}
                      color={filtersActive || showFilterPanel ? colors.primary : colors.text}
                    />
                    {filtersActive && (
                      <View
                        style={[
                          styles.filterActiveDot,
                          { backgroundColor: colors.primary, borderColor: colors.background },
                        ]}
                      />
                    )}
                  </TouchableOpacity>
                </GlassWrap>

                <GlassSurface
                  style={[
                    styles.searchInputContainer,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.surfaceOutline,
                    },
                  ]}
                >
                  <Ionicons
                    name="search"
                    size={18}
                    color={colors.textSecondary}
                    style={styles.searchInputIcon}
                  />
                  <TextInput
                    ref={queryInputRef}
                    value={query}
                    onChangeText={setQuery}
                    style={[styles.searchInput, { color: colors.text }]}
                    placeholder={t('screens.search.placeholder')}
                    placeholderTextColor={colors.textSecondary}
                    autoCorrect={false}
                    autoCapitalize="none"
                    returnKeyType="search"
                    onSubmitEditing={handleSubmit}
                  />
                  {query.length > 0 && !isLoading && (
                    <TouchableOpacity
                      onPress={onClearQuery}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityLabel={t('common.clearSearch')}
                    >
                      <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                    </TouchableOpacity>
                  )}
                  {isLoading && (
                    <ActivityIndicator
                      size="small"
                      color={colors.primary}
                      style={{ marginLeft: spacing.xs }}
                    />
                  )}
                </GlassSurface>

                <GlassWrap
                  enabled={glass}
                  interactive
                  tintColor={query.trim() ? colors.primary : undefined}
                  style={styles.submitButton}
                >
                  <TouchableOpacity
                    style={
                      glass
                        ? styles.glassButtonFill
                        : [
                            styles.submitButton,
                            {
                              backgroundColor: query.trim()
                                ? colors.primary
                                : colors.surfaceOutline,
                            },
                          ]
                    }
                    onPress={handleSubmit}
                    activeOpacity={0.7}
                    disabled={!query.trim()}
                    accessibilityLabel={t('screens.search.tabTitle')}
                    hitSlop={HEADER_BUTTON_HIT_SLOP}
                  >
                    <Ionicons
                      name="arrow-forward"
                      size={20}
                      color={glass && !query.trim() ? colors.textSecondary : colors.onAccent}
                    />
                  </TouchableOpacity>
                </GlassWrap>
              </View>

              {/* Plugin chip row */}
              <View style={styles.filterRow}>
                <ScrollView
                  ref={pluginRowRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterRowContainer}
                >
                  <TouchableOpacity
                    style={styles.pluginsCornerButton}
                    onPress={handleOpenPlugins}
                    activeOpacity={0.7}
                    accessibilityLabel={t('screens.search.pluginsTitle')}
                  >
                    <Ionicons
                      name="extension-puzzle-outline"
                      size={20}
                      color={colors.textSecondary}
                    />
                  </TouchableOpacity>

                  {pluginChips.map((chip) => {
                    const isActive = plugin === chip.key;
                    return (
                      <FilterChip
                        key={chip.key}
                        label={chip.label}
                        icon={chip.icon}
                        // #283: tapping the icon pins/unpins a plugin; the rest of
                        // the chip still selects it.
                        onIconPress={chip.key === ALL ? undefined : () => handleTogglePin(chip.key)}
                        iconAccessibilityLabel={t(
                          chip.pinned ? 'screens.search.unpinPlugin' : 'screens.search.pinPlugin',
                          { name: chip.label },
                        )}
                        active={isActive}
                        numberOfLines={1}
                        style={styles.filterChip}
                        textStyle={styles.filterChipText}
                        onPress={() => {
                          haptics.light();
                          setPlugin(chip.key);
                          setCategory(ALL);
                        }}
                      />
                    );
                  })}
                </ScrollView>
              </View>

              {/* Tracker/indexer chip row — populates as results stream in, so it
              grows while a search is still running (each plugin/indexer
              reports at its own pace). Multi-select: toggling a chip filters
              already-fetched results client-side, it does not re-run the
              search. Rendered above Category since it's independent of which
              plugin is selected. */}
              {availableTrackers.length > 1 && (
                <View style={styles.filterRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRowContainer}
                  >
                    <View style={styles.filterRowLabel}>
                      <Ionicons name="globe-outline" size={14} color={colors.textSecondary} />
                      <Text style={[styles.filterRowLabelText, { color: colors.textSecondary }]}>
                        {t('screens.search.indexerLabel')}
                      </Text>
                    </View>
                    <FilterChip
                      label={t('screens.search.allTrackers')}
                      active={selectedTrackers.size === 0}
                      numberOfLines={1}
                      style={styles.filterChip}
                      textStyle={styles.filterChipText}
                      onPress={() => {
                        haptics.light();
                        setSelectedTrackers(new Set());
                      }}
                    />
                    {availableTrackers.map((host) => (
                      <FilterChip
                        key={host}
                        label={host}
                        active={selectedTrackers.has(host)}
                        numberOfLines={1}
                        style={styles.filterChip}
                        textStyle={styles.filterChipText}
                        onPress={() => toggleTracker(host)}
                      />
                    ))}
                  </ScrollView>
                </View>
              )}

              {/* Category chip row (only when a specific plugin is selected) */}
              {categories.length > 0 && (
                <View style={styles.filterRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRowContainer}
                  >
                    <View style={styles.filterRowLabel}>
                      <Ionicons name="folder-outline" size={14} color={colors.textSecondary} />
                      <Text style={[styles.filterRowLabelText, { color: colors.textSecondary }]}>
                        {t('screens.search.categoryLabel')}
                      </Text>
                    </View>
                    {[{ id: ALL, name: t('screens.search.allCategories') }, ...categories].map(
                      (cat) => {
                        const isActive = category === cat.id;
                        return (
                          <FilterChip
                            key={cat.id}
                            label={cat.name}
                            active={isActive}
                            numberOfLines={1}
                            style={styles.filterChip}
                            textStyle={styles.filterChipText}
                            onPress={() => {
                              haptics.light();
                              setCategory(cat.id);
                            }}
                          />
                        );
                      },
                    )}
                  </ScrollView>
                </View>
              )}

              {/* Running banner + result count */}
              {jobId !== null && (
                <View style={styles.statusBanner}>
                  <View style={styles.statusBannerLeft}>
                    {status === 'Running' ? (
                      <>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={[styles.statusBannerText, { color: colors.textSecondary }]}>
                          {t('screens.search.runningCount', { count: visibleTotal })}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                        <Text style={[styles.statusBannerText, { color: colors.textSecondary }]}>
                          {t('screens.search.foundCount', { count: visibleTotal })}
                        </Text>
                      </>
                    )}
                  </View>
                  {status === 'Running' && (
                    <TouchableOpacity
                      style={[
                        styles.stopChip,
                        { backgroundColor: colors.error, borderColor: colors.error },
                      ]}
                      onPress={() => void stop()}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="stop" size={12} color="#FFFFFF" />
                      <Text style={[styles.stopChipText, { color: '#FFFFFF' }]}>
                        {t('screens.search.stop')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Sort dropdown — appears when sort icon is toggled */}
              {showSortMenu && (
                <GlassSurface
                  popover
                  style={[
                    styles.sortDropdown,
                    {
                      backgroundColor: isDark ? colors.surface : colors.background,
                      borderColor: colors.surfaceOutline,
                    },
                  ]}
                >
                  {visibleSortOptions.map((opt) => {
                    const isActive = sortBy === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[
                          styles.sortOption,
                          isActive && {
                            backgroundColor: isDark ? colors.primaryOpac : colors.primary,
                          },
                        ]}
                        onPress={() => {
                          haptics.light();
                          if (isActive && opt.key !== 'relevance') {
                            setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
                          } else {
                            setSortBy(opt.key);
                            setSortDirection(opt.key === 'name' ? 'asc' : 'desc');
                          }
                          setShowSortMenu(false);
                        }}
                        activeOpacity={0.7}
                      >
                        <Ionicons
                          name={opt.icon}
                          size={18}
                          color={
                            isActive
                              ? isDark
                                ? colors.primary
                                : '#FFFFFF'
                              : isDark
                                ? colors.textSecondary
                                : colors.text
                          }
                        />
                        <Text
                          style={[
                            styles.sortOptionText,
                            {
                              color: isActive
                                ? isDark
                                  ? colors.primary
                                  : '#FFFFFF'
                                : isDark
                                  ? colors.textSecondary
                                  : colors.text,
                              fontWeight: isActive ? '600' : '400',
                            },
                          ]}
                        >
                          {t(opt.labelKey)}
                        </Text>
                        {isActive && (
                          <Ionicons
                            name={sortDirection === 'asc' ? 'arrow-up' : 'arrow-down'}
                            size={18}
                            color={isDark ? colors.primary : '#FFFFFF'}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                  <View style={[styles.sortDivider, { backgroundColor: colors.surfaceOutline }]} />
                  {/* Filter toggle — deliberately does not close the menu. */}
                  <TouchableOpacity
                    style={styles.sortToggleRow}
                    onPress={() => void handleToggleHideZeroSeeders(!hideZeroSeeders)}
                    activeOpacity={0.7}
                    accessible={false}
                  >
                    <Ionicons
                      name="eye-off-outline"
                      size={18}
                      color={isDark ? colors.textSecondary : colors.text}
                    />
                    <Text
                      style={[
                        styles.sortOptionText,
                        { color: isDark ? colors.textSecondary : colors.text },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {t('screens.search.hideZeroSeeders')}
                    </Text>
                    <Switch
                      value={hideZeroSeeders}
                      onValueChange={(value) => void handleToggleHideZeroSeeders(value)}
                      trackColor={{ false: colors.surfaceOutline, true: colors.primary }}
                      ios_backgroundColor={colors.surfaceOutline}
                      accessibilityRole="switch"
                      accessibilityLabel={t('screens.search.hideZeroSeeders')}
                      accessibilityState={{ checked: hideZeroSeeders }}
                    />
                  </TouchableOpacity>
                  {/* Group duplicates (#267) — same shape as the toggle above. */}
                  <TouchableOpacity
                    style={styles.sortToggleRow}
                    onPress={() => void handleToggleGroupDuplicates(!groupDuplicates)}
                    activeOpacity={0.7}
                    accessible={false}
                  >
                    <Ionicons
                      name="layers-outline"
                      size={18}
                      color={isDark ? colors.textSecondary : colors.text}
                    />
                    <Text
                      style={[
                        styles.sortOptionText,
                        { color: isDark ? colors.textSecondary : colors.text },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                    >
                      {t('screens.search.groupDuplicates')}
                    </Text>
                    <Switch
                      value={groupDuplicates}
                      onValueChange={(value) => void handleToggleGroupDuplicates(value)}
                      trackColor={{ false: colors.surfaceOutline, true: colors.primary }}
                      ios_backgroundColor={colors.surfaceOutline}
                      accessibilityRole="switch"
                      accessibilityLabel={t('screens.search.groupDuplicates')}
                      accessibilityState={{ checked: groupDuplicates }}
                    />
                  </TouchableOpacity>
                </GlassSurface>
              )}

              {/* Filter panel (#266) — floats like the sort dropdown. */}
              {showFilterPanel && (
                <SearchFilterPanel
                  draft={stagedDraft}
                  onChange={patchStagedDraft}
                  searchIn={stagedSearchIn}
                  onSearchInChange={setStagedSearchIn}
                  onClear={handleClearPanel}
                  onApply={handleApplyFilters}
                />
              )}
            </View>
          </TouchableWithoutFeedback>
        </Animated.View>

        {/* Tapping anywhere outside the open filter panel closes it (and the
            keyboard). Sits above the results list but below the header, so
            the search row, chips and panel itself stay interactive. */}
        {showFilterPanel && (
          <Pressable style={styles.filterBackdrop} onPress={closeFilterPanel} accessible={false} />
        )}

        {/* Results list / empty state */}
        {listItems.length === 0 ? (
          tabBarInset > 0 ? (
            <View style={{ flex: 1, paddingBottom: tabBarInset }}>{renderEmptyState()}</View>
          ) : (
            renderEmptyState()
          )
        ) : (
          <FlatList
            // Wide windows (iPhone Duo unfolded, iPad): two result columns. The
            // key remounts the list when the column count changes (FlatList
            // can't change numColumns in place).
            key={resultColumns}
            numColumns={resultColumns}
            columnWrapperStyle={resultColumns > 1 ? styles.resultColumns : undefined}
            data={listItems}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View style={resultColumns > 1 ? styles.resultColumn : undefined}>
                <SearchResultGroupRow
                  group={item}
                  isAggregatedSource={isAggregatedSource}
                  onAddGroup={handleAddGroup}
                  onAddResult={handleAddResult}
                  onQuickAddGroup={instantAddGroup}
                  onQuickAddResult={instantAddResult}
                  onLongPress={handleLongPressResult}
                  onOpenLink={handleOpenLink}
                  onCopyUrl={handleCopyUrl}
                  addingUrl={pendingAddUrl}
                  isInCart={cart.has}
                  onToggleCart={handleToggleCart}
                  onToggleCartGroup={handleToggleCartGroup}
                />
              </View>
            )}
            contentContainerStyle={readable.contentStyle({
              paddingBottom: spacing.xxxl + tabBarInset,
              paddingTop: headerHeight + spacing.xs,
            })}
            scrollIndicatorInsets={tabBarInset > 0 ? { bottom: tabBarInset } : undefined}
            onScroll={handleScroll}
            scrollEventThrottle={50}
            keyboardShouldPersistTaps="handled"
            // Scrolling or starting a drag on the result list dismisses the keyboard
            // on iOS, matching the system Mail/Messages convention.
            keyboardDismissMode="on-drag"
            removeClippedSubviews={false}
            initialNumToRender={10}
            maxToRenderPerBatch={5}
            windowSize={10}
          />
        )}

        {/* Floating cart button (#217) — appears once something is queued,
            opens the review sheet rather than checking out directly so the
            user can prune the batch first. */}
        {cart.count > 0 && (
          <TouchableOpacity
            style={[
              styles.cartFab,
              { backgroundColor: colors.primary },
              tabBarInset > 0 && { bottom: styles.cartFab.bottom + tabBarInset },
            ]}
            onPress={() => {
              haptics.medium();
              setCartModalVisible(true);
            }}
            activeOpacity={0.85}
            accessibilityLabel={t('screens.search.cartAccessibility', { count: cart.count })}
          >
            <Ionicons name="cart" size={24} color="#FFFFFF" />
            <View
              style={[
                styles.cartFabBadge,
                { backgroundColor: colors.error, borderColor: colors.background },
              ]}
            >
              <Text style={styles.cartFabBadgeText}>{cart.count}</Text>
            </View>
          </TouchableOpacity>
        )}
      </View>

      <ActionMenu
        visible={actionResult !== null}
        onClose={() => {
          setActionResult(null);
          setActionGroup(null);
        }}
        items={actionItems}
      />

      <SearchCartModal
        visible={cartModalVisible}
        items={cart.items}
        onRemove={cart.remove}
        onClearAll={() => {
          cart.clear();
          setCartModalVisible(false);
        }}
        onCheckout={() => {
          setCartModalVisible(false);
          router.push({ pathname: '/torrents/add', params: { fromCart: '1' } });
        }}
        onClose={() => setCartModalVisible(false)}
      />
    </>
  );
}

// ────────────────────────────────────────────────────── styles ────────────

/** Widest the Search header's controls get on wide windows. */
const SEARCH_HEADER_MAX_WIDTH = 640;

/** Padding that clears a rounded screen corner when there's no top inset. */
const SCREEN_CORNER_CLEARANCE = 20;

/** Content width at which Search shows results in two columns. */
const SEARCH_TWO_COLUMN_MIN_WIDTH = 700;

const styles = StyleSheet.create({
  splitRow: { flex: 1, flexDirection: 'row' },
  splitFill: { flex: 1 },
  splitDetail: { borderLeftWidth: StyleSheet.hairlineWidth },
  resultColumns: { gap: spacing.md },
  resultColumn: { flex: 1, minWidth: 0 },
  container: {
    flex: 1,
  },
  headerContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
  },
  searchCard: {
    // 6pt side gutter, matching the result rows and the Torrents tab.
    paddingHorizontal: spacing.xs + spacing.xs / 2,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  iconButton: {
    width: HEADER_CONTROL_SIZE,
    height: HEADER_CONTROL_SIZE,
    borderRadius: HEADER_CONTROL_SIZE / 2,
    borderWidth: 0.5,
    justifyContent: 'center',
    alignItems: 'center',
    ...shadows.small,
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: HEADER_CONTROL_SIZE / 2,
    paddingHorizontal: spacing.md,
    height: HEADER_CONTROL_SIZE,
    borderWidth: 0.5,
    ...shadows.small,
  },
  searchInputIcon: {
    marginRight: spacing.xs + 2,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
  },
  // Liquid Glass: a control's touchable filling its GlassWrap.
  glassButtonFill: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'center',
    // Round like its GlassWrap, so an active-state fill stays a circle.
    borderRadius: HEADER_CONTROL_SIZE / 2,
  },
  submitButton: {
    width: HEADER_CONTROL_SIZE,
    height: HEADER_CONTROL_SIZE,
    borderRadius: HEADER_CONTROL_SIZE / 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  filterRowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingBottom: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  filterRowLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
  },
  filterRowLabelText: {
    ...typography.captionSemibold,
    letterSpacing: 0.2,
  },
  pluginsCornerButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  filterChip: {
    ...buttonStyles.chip,
    maxWidth: 180,
  },
  filterChipText: {
    ...buttonText.chip,
    letterSpacing: 0.2,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs + 2,
  },
  statusBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    flex: 1,
  },
  statusBannerText: {
    ...typography.caption,
  },
  stopChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm,
    borderRadius: borderRadius.full,
    borderWidth: 0.5,
  },
  stopChipText: {
    ...typography.captionSemibold,
  },
  filterActiveDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  // Full-screen catcher behind the header (zIndex 1000) and above the list.
  filterBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 900,
  },
  // True floating popup anchored under the sort button (left side of the
  // search row: 8 card padding + 42 button + 4 gap), overlaying the chip
  // rows instead of sitting inline below them — matches the Torrents tab.
  sortDropdown: {
    position: 'absolute',
    top: 54,
    left: spacing.md,
    // Fixed width, not minWidth: with a content-sized width the toggle labels
    // measured wider than the dropdown, wrapped to two lines, and the last row
    // got clipped by `overflow: hidden`.
    width: 300,
    maxWidth: '100%',
    borderRadius: borderRadius.large,
    borderWidth: 0.5,
    ...shadows.large,
    zIndex: 1000,
    overflow: 'hidden',
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  sortOptionText: {
    flex: 1,
    fontSize: 15,
  },
  sortDivider: {
    height: StyleSheet.hairlineWidth,
  },
  sortToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
    gap: spacing.lg,
  },
  emptySubtitle: {
    ...typography.secondary,
    textAlign: 'center',
  },
  cartFab: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.large,
  },
  cartFabBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartFabBadgeText: {
    ...typography.captionSemibold,
    color: '#FFFFFF',
  },
});

// A render error in this tab shows a retry screen inside the tab instead of
// taking down the whole app (tabs mount eagerly under native tabs — #334).
export { AppErrorBoundary as ErrorBoundary } from '@/components/AppErrorBoundary';
