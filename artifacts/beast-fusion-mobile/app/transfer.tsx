import React, { useState } from 'react';
import { Image, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { ActionButton, AppPage, Panel } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { transferPlayerToDevice, type TransferProgress } from '@/lib/player-transfer';

export default function TransferScreen() {
  const colors = useColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      await transferPlayerToDevice(email.trim(), password, setProgress);
      setPassword('');
      router.replace('/(tabs)');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The transfer did not finish. Retry while online.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppPage scroll={false}>
      <KeyboardAwareScrollViewCompat
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 30, gap: 18 }}
        bottomOffset={26}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Image source={require('@/assets/images/wordmark.png')} style={{ width: 128, height: 128 }} resizeMode="contain" />
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 29 }}>Beast Fusion</Text>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 2 }}>OFFLINE ANDROID GAME</Text>
        </View>
        <Panel>
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 20 }}>Transfer your account</Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 }}>
            Sign in once to copy your profile, cards, pets, decks, cosmetics, and supported progress to this phone. Your password and login session are not saved.
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 6 }}>EMAIL</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            placeholder="Email for your Beast Fusion account"
            placeholderTextColor={colors.mutedForeground}
            editable={!busy}
            style={{ minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.input, backgroundColor: colors.background, color: colors.foreground, paddingHorizontal: 14, fontFamily: 'Inter_400Regular' }}
          />
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 2 }}>PASSWORD</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            autoCapitalize="none"
            returnKeyType="done"
            onSubmitEditing={() => { void submit(); }}
            placeholder="Account password"
            placeholderTextColor={colors.mutedForeground}
            editable={!busy}
            style={{ minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.input, backgroundColor: colors.background, color: colors.foreground, paddingHorizontal: 14, fontFamily: 'Inter_400Regular' }}
          />
          {error ? <Text accessibilityRole="alert" style={{ color: colors.destructive, fontFamily: 'Inter_500Medium', lineHeight: 20 }}>{error}</Text> : null}
          {progress ? (
            <Text accessibilityLiveRegion="polite" style={{ color: colors.primary, fontFamily: 'Inter_500Medium', fontSize: 13 }}>
              {progress.label}{progress.total > 1 ? ` · ${progress.current}/${progress.total}` : ''}
            </Text>
          ) : null}
          <ActionButton label={busy ? 'Transferring…' : 'Sign in and transfer'} onPress={submit} disabled={!email.includes('@') || password.length < 1} busy={busy} />
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
            Connect to Wi-Fi before starting. Keep the app open until the artwork is saved.
          </Text>
        </Panel>
      </KeyboardAwareScrollViewCompat>
    </AppPage>
  );
}
