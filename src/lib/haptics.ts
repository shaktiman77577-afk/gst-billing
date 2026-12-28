// Small vibrations that confirm a touch. Never allowed to break an action:
// phones without a vibration motor (or with it turned off) just skip it.
import * as Haptics from 'expo-haptics';

const quiet = (p: Promise<void>) => void p.catch(() => {});

export const haptic = {
  /** Stepping a quantity, switching a tab, choosing an option. */
  tick: () => quiet(Haptics.selectionAsync()),
  /** Opening the + menu, adding an item. */
  tap: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  success: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  error: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
