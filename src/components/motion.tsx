// The app's movements, in one place, so everything moves the same way: short
// and soft. They run on the UI thread (Reanimated), so a busy screen does not
// make them stutter, and they are skipped when the phone asks for less motion.
import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  Modal,
  PanResponder,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  TextProps,
  useWindowDimensions,
  View,
  ViewProps,
  ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  makeMutable,
  SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { formatPaise } from '../lib/money';
import { colors, radius } from '../theme';
import { Text } from './Text';

const OUT = Easing.bezier(0.22, 1, 0.36, 1);
const SPRING = { damping: 18, stiffness: 320, mass: 0.6 };

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A Pressable that sinks a little under the finger. For buttons and tiles. */
export function Press({ style, onPressIn, onPressOut, children, ...rest }: PressableProps) {
  const scale = useSharedValue(1);
  const [pressed, setPressed] = useState(false);
  const sink = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        setPressed(true);
        scale.value = withTiming(0.97, { duration: 80 });
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        scale.value = withSpring(1, SPRING);
        onPressOut?.(e);
      }}
      style={[typeof style === 'function' ? style({ pressed }) : style, sink]}
    >
      {children as ReactNode}
    </AnimatedPressable>
  );
}

/** Runs 0 → 1 once, when the view appears. */
function useAppear(ms: number, delay = 0) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(delay, withTiming(1, { duration: ms, easing: OUT }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return v;
}

// These only fade, move or scale what is drawn. They never touch the layout,
// so nothing around them can end up in the wrong place.

/** Content that eases in when it appears. */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const v = useAppear(260, delay);
  const ease = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (1 - v.value) * 10 }] }));
  return <Animated.View style={[style, ease]}>{children}</Animated.View>;
}

/** Scales in: a dialog. */
export function ScaleIn({ children, style, ...rest }: ViewProps) {
  const v = useAppear(200);
  const ease = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: 0.94 + v.value * 0.06 }] }));
  return (
    <Animated.View {...rest} style={[style, ease]}>
      {children}
    </Animated.View>
  );
}

/** Pops in with a small bounce — the tick after a save. */
export function PopIn({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const v = useSharedValue(0.3);
  useEffect(() => {
    v.value = withSpring(1, { damping: 9, stiffness: 180, mass: 0.7 });
  }, [v]);
  const pop = useAnimatedStyle(() => ({
    opacity: interpolate(v.value, [0.3, 0.7], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: v.value }],
  }));
  return <Animated.View style={[style, pop]}>{children}</Animated.View>;
}

/**
 * A section that opens and closes under its heading. The content is measured
 * and the height follows it, also when the content itself grows.
 */
export function Accordion({ open, children, style }: { open: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [mounted, setMounted] = useState(open);
  const height = useSharedValue(0);
  const p = useSharedValue(0);
  const wanted = useRef(open);
  wanted.current = open;
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    const closed = () => {
      if (!wanted.current) setMounted(false);
    };
    if (open) p.value = withTiming(1, { duration: 260, easing: OUT });
    else
      p.value = withTiming(0, { duration: 180, easing: Easing.out(Easing.quad) }, () => {
        scheduleOnRN(closed);
      });
  }, [open, p]);
  const box = useAnimatedStyle(() => ({ height: height.value * p.value, opacity: p.value }));
  if (!mounted) return null;
  return (
    <Animated.View style={[styles.clip, box]}>
      <View
        style={styles.measured}
        onLayout={(e) => {
          height.value = e.nativeEvent.layout.height;
        }}
      >
        <View style={style}>{children}</View>
      </View>
    </Animated.View>
  );
}

/** A row that folds away before it is really removed. Until then it is a plain view. */
export function Foldable({
  folding,
  onFolded,
  children,
  style,
}: {
  folding: boolean;
  onFolded: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const height = useSharedValue(0);
  const p = useSharedValue(1);
  const on = useSharedValue(false);
  const done = useRef(onFolded);
  done.current = onFolded;
  useEffect(() => {
    if (!folding) return;
    const finish = () => done.current();
    on.value = true;
    p.value = withTiming(0, { duration: 160, easing: Easing.out(Easing.quad) }, () => {
      scheduleOnRN(finish);
    });
  }, [folding, on, p]);
  const box = useAnimatedStyle(() => (on.value ? { height: height.value * p.value, opacity: p.value, paddingVertical: 0 } : {}));
  return (
    <Animated.View
      pointerEvents={folding ? 'none' : 'auto'}
      onLayout={(e) => {
        if (!folding) height.value = e.nativeEvent.layout.height;
      }}
      style={[styles.clip, style, box]}
    >
      {children}
    </Animated.View>
  );
}

/** Money that counts to its new value when it changes. Shows the exact amount at once when it first appears. */
export function Money({ paise, ...rest }: { paise: number } & Omit<TextProps, 'children'>) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(paise);
  const current = useRef(paise);
  useEffect(() => {
    const start = current.current;
    if (start === paise) return;
    if (reduced) {
      current.current = paise;
      setShown(paise);
      return;
    }
    const began = Date.now();
    let frame = 0;
    const step = () => {
      const p = Math.min(1, (Date.now() - began) / 320);
      const eased = 1 - (1 - p) ** 3;
      // Whole rupees while it runs, the exact amount at the end.
      current.current = p === 1 ? paise : Math.round((start + (paise - start) * eased) / 100) * 100;
      setShown(current.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [paise, reduced]);
  return (
    <Text {...rest} accessibilityLabel={formatPaise(paise)}>
      {formatPaise(shown)}
    </Text>
  );
}

// ---------- tabs ----------
const tabValues = new Map<string, SharedValue<number>>();
const tabValue = (name: string) => {
  let v = tabValues.get(name);
  if (!v) tabValues.set(name, (v = makeMutable(1)));
  return v;
};

/** Call when a tab is pressed; its screen eases in (see TabScene). */
export function playTab(name: string) {
  const v = tabValue(name);
  v.value = 0;
  v.value = withTiming(1, { duration: 240, easing: OUT });
}

export function TabScene({ name, children }: { name: string; children: ReactNode }) {
  const v = tabValue(name);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(v.value, [0, 1], [0.2, 1]),
    transform: [{ translateY: interpolate(v.value, [0, 1], [10, 0]) }],
  }));
  return <Animated.View style={[styles.fill, style]}>{children}</Animated.View>;
}

/** Tab bar icon with a small bounce when its tab opens. */
export function Bounce({ on, children }: { on: boolean; children: ReactNode }) {
  const scale = useSharedValue(1);
  const first = useRef(true);
  useEffect(() => {
    if (on && !first.current) {
      scale.value = 0.8;
      scale.value = withSpring(1, { damping: 9, stiffness: 260, mass: 0.6 });
    }
    first.current = false;
  }, [on, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

// ---------- bottom sheet ----------
type SheetProps = {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/**
 * Bottom sheet: the dark layer fades while the sheet slides up, and it can be
 * pulled down to close. It stays mounted until the closing movement is done.
 */
export function Sheet(props: SheetProps) {
  const [shown, setShown] = useState(props.visible);
  if (props.visible && !shown) setShown(true);
  if (!shown) return null;
  return (
    <Modal visible transparent animationType="none" onRequestClose={props.onClose} statusBarTranslucent navigationBarTranslucent>
      <SheetBody {...props} onGone={() => setShown(false)} />
    </Modal>
  );
}

// Lives inside the Modal, so its movement starts once it is really on screen.
function SheetBody({ visible, onClose, onGone, children, style }: SheetProps & { onGone: () => void }) {
  const { t } = useApp();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const open = useSharedValue(0); // 0 closed, 1 open
  const drag = useSharedValue(0); // how far it is pulled down
  const close = useRef(onClose);
  close.current = onClose;
  const wanted = useRef(visible);
  wanted.current = visible;

  const left = useRef(onGone);
  left.current = onGone;

  useEffect(() => {
    // Opened again while closing: `wanted` keeps it on screen.
    const gone = () => {
      if (!wanted.current) left.current();
    };
    if (visible) {
      drag.value = 0;
      open.value = withTiming(1, { duration: 320, easing: OUT });
    } else {
      open.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.cubic) }, () => {
        scheduleOnRN(gone);
      });
    }
  }, [visible, open, drag]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 4,
      onPanResponderMove: (_e, g) => {
        drag.value = Math.max(0, g.dy);
      },
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 90 || g.vy > 0.8) close.current();
        else drag.value = withSpring(0, SPRING);
      },
      onPanResponderTerminate: () => {
        drag.value = withSpring(0, SPRING);
      },
    }),
  ).current;

  const dim = useAnimatedStyle(() => ({ opacity: open.value * interpolate(drag.value, [0, height], [1, 0.2]) }));
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(open.value, [0, 1], [height * 0.75, 0]) + drag.value }],
  }));

  return (
      <View style={styles.root}>
        <Animated.View style={[styles.dim, dim]}>
          <Pressable style={styles.fill} onPress={onClose} accessibilityLabel={t('cancel')} />
        </Animated.View>
        <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }, slide, style]}>
          <View {...pan.panHandlers} style={styles.handleArea}>
            <View style={styles.handle} />
          </View>
          {children}
        </Animated.View>
      </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  measured: { position: 'absolute', top: 0, left: 0, right: 0 },
  root: { flex: 1, justifyContent: 'flex-end' },
  fill: { flex: 1 },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,23,42,0.5)' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '88%',
  },
  handleArea: { height: 26, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong },
});
