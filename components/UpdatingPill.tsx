/**
 * UpdatingPill.tsx — small "Updating…" badge floated over content that stays on
 * screen while it refreshes (returning from the background, an automatic
 * re-login). Appears only once the refresh has taken a moment, so a quick one
 * doesn't flash it, and never intercepts touches.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { borderRadius, spacing } from '@/constants/spacing';
import { useTheme } from '@/context/ThemeContext';

const SHOW_DELAY_MS = 400;

interface UpdatingPillProps {
  /** Distance from the top of the parent. */
  top: number;
}

/** Mount it while the refresh runs; unmount it when done. */
export function UpdatingPill({ top }: UpdatingPillProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <View style={[styles.container, { top }]} pointerEvents="none">
      <View
        testID="updating-pill"
        style={[
          styles.pill,
          { backgroundColor: colors.surface, borderColor: colors.surfaceOutline },
        ]}
      >
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={[styles.text, { color: colors.text }]}>{t('common.updating')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 5,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: {
    fontSize: 13,
    fontWeight: '500',
  },
});
