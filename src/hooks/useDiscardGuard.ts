// Asks before a half-made bill is thrown away by the back button or gesture.
import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useRef } from 'react';
import { AppAlert } from '../components/AppDialog';
import { useApp } from '../context/AppContext';

export function useDiscardGuard(dirty: boolean) {
  const navigation = useNavigation();
  const { t } = useApp();
  const allow = useRef(false);

  usePreventRemove(dirty, ({ data }) => {
    if (allow.current) {
      navigation.dispatch(data.action);
      return;
    }
    AppAlert.alert(t('v3_discardTitle'), t('v3_discardMsg'), [
      { text: t('v3_keepEditing'), style: 'cancel' },
      { text: t('v3_discard'), style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  /** Call right before leaving on purpose (after a save). */
  return () => {
    allow.current = true;
  };
}
