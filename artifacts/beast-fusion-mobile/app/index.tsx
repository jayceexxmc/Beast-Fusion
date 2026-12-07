import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { loadLocalSave } from '@/lib/local-save';

export default function StartupRoute() {
  const colors = useColors();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    loadLocalSave()
      .then((save) => {
        if (active) router.replace(save ? '/(tabs)' : '/transfer');
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not read local game data.');
      });
    return () => { active = false; };
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, padding: 24, gap: 12 }}>
      {error ? <Text style={{ color: colors.destructive, fontFamily: 'Inter_500Medium', textAlign: 'center' }}>{error}</Text> : <ActivityIndicator color={colors.primary} />}
      <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular' }}>Opening Beast Fusion…</Text>
    </View>
  );
}
