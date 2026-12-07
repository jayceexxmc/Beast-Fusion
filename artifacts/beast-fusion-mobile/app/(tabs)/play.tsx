import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPage, EmptyState, PageTitle, Panel } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { loadLocalSave, type LocalSave } from '@/lib/local-save';
import { OFFLINE_RAID_DIFFICULTIES } from '@/lib/raid-balance';

export default function PlayScreen() {
  const colors = useColors();
  const [save, setSave] = useState<LocalSave | null>(null);
  useEffect(() => { loadLocalSave().then(setSave).catch(() => setSave(null)); }, []);
  const templates = save?.raidTemplates ?? [];

  return (
    <AppPage>
      <PageTitle eyebrow="Play offline" title="Game modes" subtitle="Local battles and minigames are being ported from the website. Room Raid rules are ready for offline gameplay." />
      <Panel>
        <Text style={[styles.heading, { color: colors.foreground }]}>Room Raid difficulty HP</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>
          New raids use the admin-set difficulty on each template. Existing web rooms keep their saved HP.
        </Text>
        {OFFLINE_RAID_DIFFICULTIES.map((difficulty) => (
          <View key={difficulty.id} style={[styles.tier, { borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.tierName, { color: colors.foreground }]}>{difficulty.label}</Text>
              <Text style={[styles.body, { color: colors.mutedForeground }]}>
                {difficulty.baseHp.toLocaleString()} base HP · +{difficulty.hpPerPetLevel.toLocaleString()} per pet level
              </Text>
            </View>
          </View>
        ))}
      </Panel>
      <Panel>
        <Text style={[styles.heading, { color: colors.foreground }]}>Transferred raid templates</Text>
        {templates.length === 0 ? (
          <EmptyState title="Templates appear after transfer" detail="The app will copy available raid templates during the one-time account transfer." />
        ) : templates.map((template, index) => {
          const difficultyId = String(template.default_difficulty ?? 'hard');
          const difficulty = OFFLINE_RAID_DIFFICULTIES.find((tier) => tier.id === difficultyId) ?? OFFLINE_RAID_DIFFICULTIES[2]!;
          const boss = template.boss && typeof template.boss === 'object'
            ? (template.boss as Record<string, unknown>)
            : {};
          const name = String(boss.name ?? template.name ?? `Raid ${index + 1}`);
          return (
            <View key={String(template.id ?? index)} style={[styles.tier, { borderColor: colors.border }]}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.tierName, { color: colors.foreground }]}>{name}</Text>
                <Text style={[styles.body, { color: colors.mutedForeground }]}>
                  {difficulty.label} · {difficulty.baseHp.toLocaleString()} base HP
                </Text>
              </View>
            </View>
          );
        })}
      </Panel>
      <Panel>
        <Text style={[styles.heading, { color: colors.foreground }]}>Next offline modes</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>
          Battle Arena, the minigame hub, and active Raid combat are not playable in this source-preview milestone yet. Their website versions remain available during the migration.
        </Text>
      </Panel>
    </AppPage>
  );
}

const styles = StyleSheet.create({
  heading: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 },
  tier: { borderTopWidth: 1, paddingTop: 11, flexDirection: 'row', alignItems: 'center', gap: 8 },
  tierName: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
});
