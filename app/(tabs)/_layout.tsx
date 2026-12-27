import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { useState } from 'react';
import { ColorValue, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CreateSheet } from '../../src/components/CreateSheet';
import { IconName } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { colors, fontFamilyFor } from '../../src/theme';

function tabIcon(active: IconName, inactive: IconName) {
  return ({ focused, color }: { focused: boolean; color: ColorValue }) => (
    <Ionicons name={focused ? active : inactive} size={23} color={color} />
  );
}

export default function TabsLayout() {
  const { t, language } = useApp();
  const insets = useSafeAreaInsets();
  const [create, setCreate] = useState(false);
  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.muted,
          tabBarLabelStyle: { fontSize: 12, fontFamily: fontFamilyFor('500', language ?? 'en') },
          tabBarAllowFontScaling: false,
          tabBarHideOnKeyboard: true,
          tabBarStyle: {
            backgroundColor: colors.white,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            height: 66 + insets.bottom,
            paddingTop: 6,
            paddingBottom: insets.bottom + 6,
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
                <Pressable
                  onPress={() => setCreate(true)}
                  accessibilityRole="button"
                  accessibilityLabel={t('v3_createTitle')}
                  style={({ pressed }) => [styles.plus, pressed && { opacity: 0.8 }]}
                >
                  <Ionicons name="add" size={30} color={colors.white} />
                </Pressable>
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
    width: 60,
    height: 50,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
