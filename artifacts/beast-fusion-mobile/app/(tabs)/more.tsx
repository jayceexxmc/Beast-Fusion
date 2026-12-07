import React, { useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';
import { router } from 'expo-router';
import { AppPage, ActionButton, EmptyState, PageTitle, Panel } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { importLocalBackup, exportLocalBackup } from '@/lib/local-backup';
import { clearLocalSave, loadLocalSave, type LocalSave } from '@/lib/local-save';

export default function MoreScreen() {
  const colors = useColors();
  const [save, setSave] = useState<LocalSave | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { loadLocalSave().then(setSave).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Save could not be loaded.')); }, []);

  const exportBackup = async () => {
    if (!save) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await exportLocalBackup(save);
      setMessage('Backup file prepared. Choose a private location you control.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Backup export failed.');
    } finally {
      setBusy(false);
    }
  };

  const restoreBackup = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const restored = await importLocalBackup();
      if (restored) {
        setSave(restored);
        setMessage('Backup restored to this device.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Backup restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const resetDeviceSave = () => {
    Alert.alert(
      'Delete this device save?',
      'This removes the local profile, game progress, and imported artwork from the app. Export a backup first if you may need it later.',
      [
        { text: 'Keep save', style: 'cancel' },
        { text: 'Delete save', style: 'destructive', onPress: () => {
          void clearLocalSave().then(() => {
            setSave(null);
            router.replace('/transfer');
          }).catch(() => setError('The device save could not be deleted.'));
        } },
      ],
    );
  };

  const confirmRestore = () => {
    if (!save) {
      void restoreBackup();
      return;
    }
    Alert.alert(
      'Replace this device save?',
      'Restoring replaces this profile, local game progress, and downloaded artwork with the backup contents.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace save', style: 'destructive', onPress: () => { void restoreBackup(); } },
      ],
    );
  };

  return (
    <AppPage>
      <PageTitle eyebrow="Device settings" title="More" subtitle="Back up or restore your offline game data." />
      {error ? <EmptyState title="Action failed" detail={error} /> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={{ color: colors.primary, fontFamily: 'Inter_500Medium' }}>{message}</Text> : null}
      <Panel>
        <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 18 }}>Local backup</Text>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 }}>
          Backup includes the imported save and downloaded card artwork. Keep the file somewhere private; it contains your game progress.
        </Text>
        <ActionButton label="Export backup" onPress={exportBackup} disabled={!save} busy={busy} />
        <ActionButton label="Restore backup" onPress={confirmRestore} secondary disabled={busy} busy={busy} />
      </Panel>
      <Panel>
        <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 18 }}>Transfer status</Text>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 }}>
          {save ? `Imported ${save.cards.length} cards and ${save.companions.length} pets on ${new Date(save.transferredAt).toLocaleDateString()}. The app does not sync with the website.` : 'No local save is installed.'}
        </Text>
      </Panel>
      {save ? (
        <ActionButton label="Delete device save" onPress={resetDeviceSave} secondary />
      ) : null}
    </AppPage>
  );
}
