import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { AppPage, EmptyState, PageTitle, Panel } from '@/components/ui';
import { CardDetailModal } from '@/components/CardDetailModal';
import { useColors } from '@/hooks/useColors';
import { loadLocalSave, type LocalCard, type LocalSave } from '@/lib/local-save';

export default function CareScreen() {
  const colors = useColors();
  const [save, setSave] = useState<LocalSave | null>(null);
  const [selected, setSelected] = useState<LocalCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadLocalSave().then(setSave).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : 'Care Den data could not be read.');
    });
  }, []);
  const pets = useMemo(() => {
    if (!save) return [];
    const cards = new Map(save.cards.map((card) => [card.id, card]));
    return save.companions.map((companion) => ({
      companion,
      card: typeof companion.card_id === 'string' ? cards.get(companion.card_id) : undefined,
    })).filter((item): item is { companion: Record<string, unknown>; card: LocalCard } => Boolean(item.card));
  }, [save]);

  if (error) return <AppPage><EmptyState title="Care Den unavailable" detail={error} /></AppPage>;
  if (!save) return <AppPage><EmptyState title="Loading your pets" detail="Reading local Care Den progress." /></AppPage>;
  return (
    <AppPage>
      <PageTitle eyebrow="Care Den" title="Your companions" subtitle="Imported pet levels and selected artwork are available offline." />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Panel style={{ flex: 1 }}>
          <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>PETS</Text>
          <Text style={[styles.metricValue, { color: colors.foreground }]}>{pets.length}</Text>
        </Panel>
        <Panel style={{ flex: 1 }}>
          <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>FOOD</Text>
          <Text style={[styles.metricValue, { color: colors.accent }]}>{String(save.careState.food ?? 0)}</Text>
        </Panel>
      </View>
      {pets.length === 0 ? (
        <EmptyState title="No trained pets yet" detail="Cards stay in your collection until they are added to the Care Den." />
      ) : pets.map(({ companion, card }) => (
        <Pressable key={card.id} onPress={() => setSelected(card)} style={({ pressed }) => [styles.petRow, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}>
          {typeof card.local_art_uri === 'string' ? (
            <Image source={{ uri: card.local_art_uri }} contentFit="cover" style={styles.petArt} />
          ) : (
            <View style={[styles.petArt, { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }]}>
              <Feather name="image" color={colors.mutedForeground} size={22} />
            </View>
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.petName, { color: colors.foreground }]}>{String(card.pet_nickname ?? card.name)}</Text>
            <Text style={[styles.petSub, { color: colors.mutedForeground }]}>Level {String(companion.level ?? 1)} · {String(card.rarity ?? 'Card')}</Text>
            <Text style={[styles.petSub, { color: colors.mutedForeground }]}>{String(companion.xp ?? 0)} XP</Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </Pressable>
      ))}
      <CardDetailModal card={selected} onClose={() => setSelected(null)} />
    </AppPage>
  );
}

const styles = StyleSheet.create({
  metricLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 1 },
  metricValue: { fontFamily: 'Inter_700Bold', fontSize: 22 },
  petRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 11, borderWidth: 1, borderRadius: 16 },
  petArt: { width: 66, height: 78, borderRadius: 10, backgroundColor: '#0e1713' },
  petName: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  petSub: { fontFamily: 'Inter_400Regular', fontSize: 12 },
});
