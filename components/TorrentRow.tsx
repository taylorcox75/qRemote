/**
 * TorrentRow.tsx — one row of the Torrents list: swipe actions, the select-mode
 * checkbox and the TorrentCard.
 *
 * Memoized, so a sync only re-renders the rows whose torrent changed. That
 * holds only while every prop is stable: the screen passes one `handlers`
 * object for the life of the list, never per-row closures.
 */
import React, { RefObject, useCallback, useEffect, useRef } from 'react';
import { GestureResponderEvent, StyleSheet, TouchableOpacity, View } from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SharedValue } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { SwipeActionsPanel } from '@/components/SwipeActionsPanel';
import { TorrentCard } from '@/components/TorrentCard';
import { borderRadius, spacing } from '@/constants/spacing';
import { useTheme } from '@/context/ThemeContext';
import { TorrentInfo } from '@/types/api';
import { ExpandedCardField } from '@/types/preferences';
import { haptics } from '@/utils/haptics';

export interface TorrentRowHandlers {
  onPress: (torrent: TorrentInfo) => void;
  onLongPress: (torrent: TorrentInfo, event?: GestureResponderEvent) => void;
  onMenuPress: (torrent: TorrentInfo, anchor: { x: number; y: number }) => void;
  onPauseResume: (torrent: TorrentInfo) => void;
  onToggleSelection: (hash: string) => void;
  onSwipePauseResume: (torrent: TorrentInfo, row: SwipeableMethods | null) => void;
  onSwipeDelete: (torrent: TorrentInfo, row: SwipeableMethods | null) => void;
  onSwipeForceStart: (torrent: TorrentInfo, row: SwipeableMethods | null) => void;
}

interface TorrentRowProps {
  torrent: TorrentInfo;
  handlers: TorrentRowHandlers;
  /** The row currently swiped open, shared by the list so opening one closes the other. */
  openRowRef: RefObject<SwipeableMethods | null>;
  selectMode: boolean;
  selected: boolean;
  /** Split view: outline the torrent shown in the detail pane. */
  outlined: boolean;
  compact: boolean;
  expandedCardFields: Record<ExpandedCardField, boolean>;
  gridColumns: 3 | 4 | 5;
  defaultCategoryColor: string;
  defaultTagColor: string;
  categoryColors: Record<string, string>;
  tagColors: Record<string, string>;
}

function TorrentRowInner({
  torrent,
  handlers,
  openRowRef,
  selectMode,
  selected,
  outlined,
  compact,
  expandedCardFields,
  gridColumns,
  defaultCategoryColor,
  defaultTagColor,
  categoryColors,
  tagColors,
}: TorrentRowProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const swipeHapticFired = useRef(false);

  // qBittorrent bumps fields the card doesn't show (time_active, …) on every
  // sync, so the callbacks read the torrent when they fire rather than closing
  // over it — otherwise they'd defeat TorrentCard's own comparator.
  const torrentRef = useRef(torrent);
  useEffect(() => {
    torrentRef.current = torrent;
  }, [torrent]);

  const handlePress = useCallback(() => handlers.onPress(torrentRef.current), [handlers]);
  const handleLongPress = useCallback(
    (event?: GestureResponderEvent) => handlers.onLongPress(torrentRef.current, event),
    [handlers],
  );
  const handleMenuPress = useCallback(
    (anchor: { x: number; y: number }) => handlers.onMenuPress(torrentRef.current, anchor),
    [handlers],
  );
  const handlePauseResume = useCallback(
    () => handlers.onPauseResume(torrentRef.current),
    [handlers],
  );

  const isPaused =
    torrent.state === 'pausedDL' ||
    torrent.state === 'pausedUP' ||
    torrent.state === 'stoppedDL' ||
    torrent.state === 'stoppedUP';
  const swipeRadius = compact ? borderRadius.medium : borderRadius.large;

  const renderRightActions = (progress: SharedValue<number>) => (
    <SwipeActionsPanel
      progress={progress}
      side="right"
      radius={swipeRadius}
      actions={[
        {
          key: 'pauseResume',
          icon: isPaused ? 'play' : 'pause',
          label: isPaused ? t('actions.resume') : t('actions.pause'),
          color: isPaused ? colors.success : colors.warning,
          onPress: () => handlers.onSwipePauseResume(torrentRef.current, swipeRef.current),
        },
        {
          key: 'delete',
          icon: 'trash',
          label: t('common.delete'),
          color: colors.error,
          onPress: () => handlers.onSwipeDelete(torrentRef.current, swipeRef.current),
        },
      ]}
    />
  );

  const renderLeftActions = (progress: SharedValue<number>) => (
    <SwipeActionsPanel
      progress={progress}
      side="left"
      radius={swipeRadius}
      actions={[
        {
          key: 'forceStart',
          icon: 'flash',
          label: t('actions.forceStart'),
          color: colors.primary,
          onPress: () => handlers.onSwipeForceStart(torrentRef.current, swipeRef.current),
        },
      ]}
    />
  );

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={60}
      leftThreshold={60}
      overshootRight={false}
      overshootLeft={false}
      renderRightActions={renderRightActions}
      renderLeftActions={renderLeftActions}
      onSwipeableWillOpen={() => {
        if (openRowRef.current && openRowRef.current !== swipeRef.current) {
          openRowRef.current.close();
        }
        openRowRef.current = swipeRef.current;
        if (!swipeHapticFired.current) {
          haptics.medium();
          swipeHapticFired.current = true;
        }
      }}
      onSwipeableClose={() => {
        if (openRowRef.current === swipeRef.current) {
          openRowRef.current = null;
        }
        swipeHapticFired.current = false;
      }}
      onSwipeableOpenStartDrag={() => {
        swipeHapticFired.current = false;
      }}
      enabled={!selectMode}
    >
      <View style={styles.row}>
        {selectMode && (
          <TouchableOpacity
            style={styles.checkbox}
            onPress={() => handlers.onToggleSelection(torrent.hash)}
            accessibilityLabel={
              selected ? t('screens.torrents.deselectTorrent') : t('screens.torrents.selectTorrent')
            }
          >
            <Ionicons
              name={selected ? 'checkbox' : 'square-outline'}
              size={24}
              color={selected ? colors.primary : colors.textSecondary}
            />
          </TouchableOpacity>
        )}
        <View style={[styles.card, outlined && [styles.outlined, { borderColor: colors.primary }]]}>
          <TorrentCard
            torrent={torrent}
            onPress={handlePress}
            onLongPress={handleLongPress}
            onMenuPress={handleMenuPress}
            onPauseResume={handlePauseResume}
            compact={compact}
            expandedCardFields={expandedCardFields}
            gridColumns={gridColumns}
            defaultCategoryColor={defaultCategoryColor}
            defaultTagColor={defaultTagColor}
            categoryColors={categoryColors}
            tagColors={tagColors}
          />
        </View>
      </View>
    </ReanimatedSwipeable>
  );
}

export const TorrentRow = React.memo(TorrentRowInner);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    width: '100%',
  },
  checkbox: {
    padding: spacing.md,
    paddingRight: spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    flex: 1,
  },
  outlined: {
    borderRadius: borderRadius.large,
    borderWidth: 2,
  },
});
