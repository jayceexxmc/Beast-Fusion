import React, { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { AppPage, EmptyState, PageTitle, Panel } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { loadLocalSave, type LocalSave } from '@/lib/local-save';

export default function HomeScreen() {
  const colors = useColors();
  const [save, setSave] = useState<LocalSave | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadLocalSave().then(setSave).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : 'The local save could not be opened.');
    });
  }, []);

  if (error) {
    return <AppPage><EmptyState title="Save needs attention" detail={error} /></AppPage>;
  }
  if (!save) return <AppPage><EmptyState title="Loading your local game" detail="Reading the save stored on this device." /></AppPage>;

  const profile = save.profile;
  const username = typeof profile.username === 'string' ? profile.username : 'Trainer';
  const level = typeof profile.level === 'number' ? profile.level : 1;
  const coins = Number(save.wallet?.balance ?? 0);
  const petCount = save.companions.length;
  return (
    <AppPage>
      <View style={{ alignItems: 'center', gap: 10, paddingTop: 8 }}>
        <Image source={require('@/assets/images/wordmark.png')} style={{ width: 98, height: 98 }} resizeMode="contain" />
        <PageTitle eyebrow="Offline field journal" title={`Welcome, ${username}`} subtitle={`Level ${level} · saved on this device`} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Panel style={{ flex: 1 }}>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_500Medium', fontSize: 12 }}>COLLECTION</Text>
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 23 }}>{save.cards.length}</Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>owned cards</Text>
        </Panel>
        <Panel style={{ flex: 1 }}>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_500Medium', fontSize: 12 }}>COINS</Text>
          <Text style={{ color: colors.accent, fontFamily: 'Inter_700Bold', fontSize: 23 }}>{coins.toLocaleString()}</Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>device balance</Text>
        </Panel>
      </View>
      <Panel>
        <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 17 }}>Your game is local</Text>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 }}>
          Imported cards, pets, decks, and account progress are saved on this phone. The transfer sign-in is not kept.
        </Text>
      </Panel>
      <Panel>
        <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 17 }}>Quick access</Text>
        <Pressable accessibilityRole="button" onPress={() => router.navigate('/(tabs)/collection')} hitSlop={8}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold', fontSize: 15, paddingVertical: 5 }}>Open collection →</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.navigate('/(tabs)/care')} hitSlop={8}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold', fontSize: 15, paddingVertical: 5 }}>View {petCount} Care Den pets →</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.navigate('/(tabs)/play')} hitSlop={8}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold', fontSize: 15, paddingVertical: 5 }}>Open offline activities →</Text>
        </Pressable>
      </Panel>
    </AppPage>
  );
}
