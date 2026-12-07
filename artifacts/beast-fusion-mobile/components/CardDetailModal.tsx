import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import type { LocalCard } from '@/lib/local-save';
import { useColors } from '@/hooks/useColors';

export function CardDetailModal({
  card,
  onClose,
}: {
  card: LocalCard | null;
  onClose: () => void;
}) {
  const colors = useColors();
  if (!card) return null;
  const art = typeof card.local_art_uri === 'string' ? card.local_art_uri : null;
  const rarity = typeof card.rarity === 'string' ? card.rarity : 'Card';
  return (
    <Modal animationType="fade" transparent visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={(event) => event.stopPropagation()}
        >
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: colors.foreground }]}>{card.name}</Text>
              <Text style={[styles.rarity, { color: colors.primary }]}>{rarity.toUpperCase()}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close card preview" onPress={onClose} hitSlop={10}>
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>
          {art ? (
            <Image source={{ uri: art }} contentFit="contain" style={styles.art} accessibilityLabel={`${card.name} artwork`} />
          ) : (
            <View style={[styles.artFallback, { backgroundColor: colors.secondary }]}>
              <Feather name="image" size={40} color={colors.mutedForeground} />
            </View>
          )}
          <View style={styles.metrics}>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>Power {card.power ?? '—'}</Text>
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>Copy {card.copies}</Text>
            {typeof card.bfa_grade === 'number' ? (
              <Text style={[styles.meta, { color: colors.accent }]}>BFA Grade {card.bfa_grade}/10</Text>
            ) : null}
          </View>
          {typeof card.description === 'string' && card.description ? (
            <Text style={[styles.description, { color: colors.mutedForeground }]}>{card.description}</Text>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000b', justifyContent: 'center', padding: 20 },
  sheet: { borderWidth: 1, borderRadius: 24, padding: 18, gap: 14, maxHeight: '88%' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 20, lineHeight: 26 },
  rarity: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 1.2, marginTop: 4 },
  art: { width: '100%', height: 380, borderRadius: 16, backgroundColor: '#0e1713' },
  artFallback: { height: 250, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  metrics: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  meta: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  description: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
});
