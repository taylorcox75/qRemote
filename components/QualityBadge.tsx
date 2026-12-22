/**
 * QualityBadge.tsx — small outlined resolution tag (4K, 1080p, 720p, SD, …) read
 * from a release name; renders nothing when the name doesn't say (#295).
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { borderRadius, spacing } from '@/constants/spacing';
import { useTheme } from '@/context/ThemeContext';
import { getVideoQualityLabel, getVideoQualityRank } from '@/utils/video-quality';

interface QualityBadgeProps {
  /** Torrent or search result name. */
  name: string;
}

export function QualityBadge({ name }: QualityBadgeProps) {
  const { colors } = useTheme();
  const quality = getVideoQualityLabel(getVideoQualityRank(name));
  if (!quality) return null;

  return (
    <View style={[styles.badge, { borderColor: colors.textSecondary }]}>
      <Text style={[styles.text, { color: colors.text }]} numberOfLines={1}>
        {quality === '2160p' ? '4K' : quality}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: borderRadius.small,
    paddingHorizontal: spacing.xs,
  },
  text: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
  },
});
