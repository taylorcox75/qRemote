import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Text,
  StyleSheet,
  Animated,
  PanResponder,
  TouchableOpacity,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets, initialWindowMetrics } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/context/ThemeContext';
import { useLiquidGlass } from '@/context/LiquidGlassContext';
import { GlassSurface } from '@/components/GlassSurface';
import { shadows } from '@/constants/shadows';
import { spacing, borderRadius } from '@/constants/spacing';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

/** Upward travel before a touch counts as a swipe rather than a tap. */
const SWIPE_START = 6;
/** Let go past this distance, or this fast (px/ms), and the toast is dismissed. */
const SWIPE_DISMISS_DISTANCE = 24;
const SWIPE_DISMISS_VELOCITY = 0.3;

interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  onHide?: () => void;
  /** Overrides the default safe-area-relative position — for screens whose
   *  own header content (search bar, buttons) would otherwise sit under it. */
  topOffsetOverride?: number;
}

export function Toast({
  message,
  type = 'info',
  duration = 3000,
  onHide,
  topOffsetOverride,
}: ToastProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // Fall back to initialWindowMetrics/hardcoded values for the brief window
  // before SafeAreaProvider has measured real insets on first render.
  const safeTop =
    insets.top ||
    initialWindowMetrics?.insets.top ||
    (Platform.OS === 'ios' ? 47 : StatusBar.currentHeight || 24);
  const [translateY] = useState(() => new Animated.Value(-100));
  const [opacity] = useState(() => new Animated.Value(0));

  // A tap, a swipe and the timer can all ask to hide; only the first counts, so
  // a late one can't take down the toast that came after this one.
  const hidingRef = useRef(false);
  const hide = useCallback(() => {
    if (hidingRef.current) return;
    hidingRef.current = true;
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -100,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onHide?.();
    });
  }, [translateY, opacity, onHide]);

  const hideRef = useRef(hide);
  useEffect(() => {
    hideRef.current = hide;
  }, [hide]);

  // Swipe up to dismiss (#301). The toast follows the finger upward only, and
  // springs back when the swipe is too short. Capturing lets it start on top of
  // the tappable body and the close button.
  const [panResponder] = useState(() => {
    const settle = () => {
      if (hidingRef.current) return;
      Animated.spring(translateY, {
        toValue: 0,
        tension: 40,
        friction: 8,
        useNativeDriver: true,
      }).start();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, { dx, dy }) =>
        dy < -SWIPE_START && Math.abs(dy) > Math.abs(dx),
      onPanResponderMove: (_event, { dy }) => {
        if (!hidingRef.current) translateY.setValue(Math.min(0, dy));
      },
      onPanResponderRelease: (_event, { dy, vy }) => {
        if (dy < -SWIPE_DISMISS_DISTANCE || vy < -SWIPE_DISMISS_VELOCITY) hideRef.current();
        else settle();
      },
      onPanResponderTerminate: settle,
    });
  });

  useEffect(() => {
    // Slide in
    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        tension: 40,
        friction: 8,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();

    // Auto hide after duration
    const timer = setTimeout(() => {
      hide();
    }, duration);

    return () => clearTimeout(timer);
  }, [duration, hide, opacity, translateY]);

  const getIcon = (): React.ComponentProps<typeof Ionicons>['name'] => {
    switch (type) {
      case 'success':
        return 'checkmark-circle';
      case 'error':
        return 'close-circle';
      case 'warning':
        return 'warning';
      default:
        return 'information-circle';
    }
  };

  const getColor = (): string => {
    switch (type) {
      case 'success':
        return colors.success;
      case 'error':
        return colors.error;
      case 'warning':
        return colors.warning;
      default:
        return colors.primary;
    }
  };

  // Liquid Glass: the material sits behind the content inside the animated
  // container (a GlassView can't take the slide/fade animation itself).
  const { enabled: glass } = useLiquidGlass();

  const topOffset = topOffsetOverride ?? safeTop + spacing.sm;

  const toastContent = (
    <Animated.View
      testID="toast"
      {...panResponder.panHandlers}
      style={[
        styles.container,
        {
          backgroundColor: glass ? 'transparent' : colors.surface,
          top: topOffset,
          // Clear side safe-area insets (iPhone Duo's top-right status island);
          // only set when non-zero, so a regular iPhone keeps the stylesheet's.
          ...(insets.left > 0 && { left: spacing.xxl + insets.left }),
          ...(insets.right > 0 && { right: spacing.xxl + insets.right }),
          transform: [{ translateY }],
          opacity,
        },
        shadows.large,
      ]}
    >
      {glass && <GlassSurface glass popover pointerEvents="none" style={styles.glass} />}
      <TouchableOpacity style={styles.content} onPress={hide} activeOpacity={0.9}>
        <Ionicons name={getIcon()} size={24} color={getColor()} />
        <Text style={[styles.message, { color: colors.text }]}>{message}</Text>
        <TouchableOpacity
          onPress={hide}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel={t('common.close')}
        >
          <Ionicons name="close" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );

  return toastContent;
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: spacing.xxl,
    right: spacing.xxl,
    borderRadius: borderRadius.medium,
    zIndex: 9999,
  },
  glass: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: borderRadius.medium,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  message: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 20,
  },
});
