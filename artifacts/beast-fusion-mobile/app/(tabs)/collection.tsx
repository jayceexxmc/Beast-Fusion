import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { AppPage, EmptyState, PageTitle } from '@/components/ui';
import { CardDetailModal } from '@/components/CardDetailModal';
import { useColors } from '@/hooks/useColors';
import { loadLocalSave, type LocalCard } from '@/lib/local-save';

function CardTile({ card, onPress }: { card: LocalCard; onPress: () => void }) {
  const colors = useColors();
  const uri = typeof card.local_art_uri === 'string' ? card.local_art_uri : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${card.name} card`}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
    >
      {uri ? (
        <Image source={{ uri }} contentFit="cover" style={styles.art} />
      ) : (
        <View style={[styles.artFallback, { backgroundColor: colors.secondary }]}>
          <Feather name="image" size={26} color={colors.mutedForeground} />
        </View>
      )}
      <Text numberOfLines={2} style={[styles.cardName, { color: colors.foreground }]}>{card.name}</Text>
      <Text style={[styles.cardMeta, { color: colors.mutedForeground }]}>{card.rarity ?? 'Card'} · Power {card.power ?? '—'}</Text>
      <Text style={[styles.copyCount, { color: colors.primary }]}>Copy {card.copies}</Text>
    </Pressable>
  );
}

export default function CollectionScreen() {
  const colors = useColors();
  const [cards, setCards] = useState<LocalCard[]>([]);
  const [selected, setSelected] = useState<LocalCard | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadLocalSave()
      .then((save) => setCards(save?.cards ?? []))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Collection could not be read.'));
  }, []);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return cards;
    return cards.filter((card) =>
      `${card.name} ${card.rarity ?? ''} ${card.category ?? ''}`.toLowerCase().includes(text),
    );
  }, [cards, query]);

  return (
    <AppPage scroll={false}>
      <FlatList
        data={filtered}
        keyExtractor={(card) => card.id}
        numColumns={2}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: 14, paddingBottom: 16 }}>
            <PageTitle eyebrow="Your collection" title={`${cards.length} cards`} subtitle="Tap a card to view its full artwork and details. Everything here is saved on this device." />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search name, rarity, or type"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />
            {error ? <EmptyState title="Collection unavailable" detail={error} /> : null}
          </View>
        }
        ListEmptyComponent={
          !error ? <EmptyState title="No cards found" detail={query ? 'Try a different search.' : 'Your transferred card collection will appear here.'} /> : undefined
        }
        renderItem={({ item }) => <CardTile card={item} onPress={() => setSelected(item)} />}
        showsVerticalScrollIndicator={false}
      />
      <CardDetailModal card={selected} onClose={() => setSelected(null)} />
    </AppPage>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 26, gap: 12 },
  row: { gap: 12 },
  tile: { flex: 1, borderWidth: 1, borderRadius: 17, padding: 9, gap: 6, marginBottom: 12 },
  art: { width: '100%', aspectRatio: 0.82, borderRadius: 12, backgroundColor: '#0e1713' },
  artFallback: { width: '100%', aspectRatio: 0.82, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardName: { fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 19, minHeight: 38 },
  cardMeta: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  copyCount: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  search: { minHeight: 48, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, fontFamily: 'Inter_400Regular' },
});
