import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { useState } from 'react';
import { ColorValue, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CreateSheet } from '../../src/components/CreateSheet';
import { Bounce, playTab, Press, TabScene } from '../../src/components/motion';
import { IconName } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { haptic } from '../../src/lib/haptics';
import { colors, fontFamilyFor } from '../../src/theme';

function tabIcon(active: IconName, inactive: IconName) {
  return ({ focused, color }: { focused: boolean; color: ColorValue }) => (
    <Bounce on={focused}>
      <Ionicons name={focused ? active : inactive} size={21} color={color} />
    </Bounce>
  );
}

export default function TabsLayout() {
  const { t, language } = useApp();
  const insets = useSafeAreaInsets();
  const [create, setCreate] = useState(false);
  return (
    <>
      <Tabs
        screenListeners={({ route, navigation }) => ({
          tabPress: () => {
            haptic.tick();
            if (!navigation.isFocused()) playTab(route.name);
          },
        })}
        screenLayout={({ route, children }) => <TabScene name={route.name}>{children}</TabScene>}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.muted,
          tabBarLabelStyle: { fontSize: 11, fontFamily: fontFamilyFor('500', language ?? 'en') },
          tabBarAllowFontScaling: false,
          tabBarHideOnKeyboard: true,
          tabBarStyle: {
            backgroundColor: colors.white,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            height: 62 + insets.bottom,
            paddingTop: 4,
            paddingBottom: insets.bottom + 4,
          },
        }}
      >
        <Tabs.Screen name="home" options={{ title: t('tabHome'), tabBarIcon: tabIcon('home', 'home-outline') }} />
        <Tabs.Screen name="bills" options={{ title: t('tabBills'), tabBarIcon: tabIcon('receipt', 'receipt-outline') }} />
        <Tabs.Screen
          name="create"
          options={{
            title: '',
            tabBarButton: () => (
              <View style={styles.plusWrap}>
                <Press
                  onPress={() => {
                    haptic.tap();
                    setCreate(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('v3_createTitle')}
                  style={({ pressed }) => [styles.plus, pressed && { opacity: 0.8 }]}
                >
                  <Ionicons name="add" size={24} color={colors.white} />
                </Press>
              </View>
            ),
          }}
        />
        <Tabs.Screen name="parties" options={{ title: t('tabParties'), tabBarIcon: tabIcon('people', 'people-outline') }} />
        <Tabs.Screen name="items" options={{ title: t('v3_tabStock'), tabBarIcon: tabIcon('cube', 'cube-outline') }} />
        {/* Opened from the button at the top of Home. */}
        <Tabs.Screen name="more" options={{ title: t('v3_menu'), href: null }} />
      </Tabs>
      <CreateSheet visible={create} onClose={() => setCreate(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  plusWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  plus: {
    width: 52,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
