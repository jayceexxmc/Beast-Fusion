import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { SupabaseClient } from '@supabase/supabase-js';
import { OfflineWordRushLauncher } from './OfflineWordRushLauncher';
const OfflineBlackjackPanel = lazy(() =>
  import('./OfflineBlackjackPanel').then((module) => ({ default: module.OfflineBlackjackPanel })),
);
const OfflineBeastdokuPanel = lazy(() =>
  import('./OfflineBeastdokuPanel').then((module) => ({ default: module.OfflineBeastdokuPanel })),
);
const OfflineBeastPegglePanel = lazy(() =>
  import('./OfflineBeastPegglePanel').then((module) => ({ default: module.OfflineBeastPegglePanel })),
);
const OfflineConnectFourPanel = lazy(() =>
  import('./OfflineConnectFourPanel').then((module) => ({ default: module.OfflineConnectFourPanel })),
);
const OfflineCheckersPanel = lazy(() =>
  import('./OfflineCheckersPanel').then((module) => ({ default: module.OfflineCheckersPanel })),
);
const OfflineChessPanel = lazy(() =>
  import('./OfflineChessPanel').then((module) => ({ default: module.OfflineChessPanel })),
);
const OfflineAnimalQuizPanel = lazy(() =>
  import('./OfflineAnimalQuizPanel').then((module) => ({ default: module.OfflineAnimalQuizPanel })),
);
const OfflineRoomRaidPanel = lazy(() =>
  import('./OfflineRoomRaidPanel').then((module) => ({ default: module.OfflineRoomRaidPanel })),
);
import { OfflineCollectionPanel } from './OfflineCollectionPanel';
import type { OfflinePlayerProfile, OfflineSaveSlot } from './lib/data-providers/contracts';
import { importOfflineProfile } from './lib/data-providers/import-offline-profile';
import { openSQLiteDataProvider } from './lib/data-providers/native-sqlite';
import { MAX_OFFLINE_ACCOUNT_TRANSFER_BYTES } from './lib/data-providers/offline-account-transfer';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import { resolveOfflineBackAction } from './lib/offline-navigation';

declare const __BF_OFFLINE_TRANSFER_CONFIGURED__: boolean;

type OfflineState = {
  profiles: OfflinePlayerProfile[];
  activeProfileId: string | null;
  slots: OfflineSaveSlot[];
  activeSlotId: string | null;
};

const emptyState: OfflineState = {
  profiles: [],
  activeProfileId: null,
  slots: [],
  activeSlotId: null,
};

function OfflineFeatureLauncher({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="offline-card offline-feature-launcher" aria-labelledby={`offline-launch-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
      <div className="offline-section-heading">
        <div>
          <p className="offline-eyebrow">Offline game</p>
          <h2 id={`offline-launch-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>{title}</h2>
        </div>
        <button
          className="offline-secondary"
          type="button"
          data-offline-back-control={open ? 'true' : undefined}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? 'Close' : `Open ${title}`}
        </button>
      </div>
      <p>{description}</p>
      {open && (
        <Suspense fallback={<p className="offline-muted" role="status">Loading this local game…</p>}>
          {children}
        </Suspense>
      )}
    </section>
  );
}

function localErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return 'Local save storage could not be opened.';
}

export default function OfflineApp() {
  const providerPromise = useMemo(
    () => Capacitor.isNativePlatform() ? openSQLiteDataProvider() : Promise.resolve(null),
    [],
  );
  const [provider, setProvider] = useState<SQLiteDataProvider | null>(null);
  const [state, setState] = useState<OfflineState>(emptyState);
  const [profileName, setProfileName] = useState('');
  const [saveName, setSaveName] = useState('');
  const [transferEmail, setTransferEmail] = useState('');
  const [transferPassword, setTransferPassword] = useState('');
  const [transferConsent, setTransferConsent] = useState(false);
  const [transferReport, setTransferReport] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progressRevision, setProgressRevision] = useState(0);
  const saveFileInput = useRef<HTMLInputElement>(null);
  const refreshingAfterResume = useRef(false);
  const oneTimeTransferAvailable = __BF_OFFLINE_TRANSFER_CONFIGURED__;

  const refresh = useCallback(async (
    dataProvider: SQLiteDataProvider,
    preferredProfileId?: string,
  ) => {
    const profiles = await dataProvider.listProfiles();
    const storedProfileId = await dataProvider.getActiveProfileId();
    const activeProfileId = profiles.some((profile) => profile.id === preferredProfileId)
      ? preferredProfileId!
      : profiles.some((profile) => profile.id === storedProfileId)
        ? storedProfileId
        : profiles[0]?.id ?? null;

    if (!activeProfileId) {
      setState({ profiles, activeProfileId: null, slots: [], activeSlotId: null });
      return;
    }

    const slots = await dataProvider.listSaveSlots(activeProfileId);
    let activeSlot = await dataProvider.getActiveSaveSlot(activeProfileId);
    if (!activeSlot && slots[0]) {
      await dataProvider.selectSaveSlot(activeProfileId, slots[0].id);
      activeSlot = slots[0];
    }
    setState({
      profiles,
      activeProfileId,
      slots,
      activeSlotId: activeSlot?.id ?? null,
    });
  }, []);

  useEffect(() => {
    let current = true;
    providerPromise.then(async (dataProvider) => {
      if (!current) return;
      if (!dataProvider) {
        setLoading(false);
        return;
      }
      setProvider(dataProvider);
      await refresh(dataProvider);
      if (current) setLoading(false);
    }).catch((cause: unknown) => {
      if (!current) return;
      setError(localErrorMessage(cause));
      setLoading(false);
    });
    return () => { current = false; };
  }, [providerPromise, refresh]);

  useEffect(() => {
    if (!provider || !Capacitor.isNativePlatform()) return;
    let current = true;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    const attach = (
      listener: Promise<{ remove: () => Promise<void> }>,
    ) => {
      void listener.then((handle) => {
        if (current) handles.push(handle);
        else void handle.remove();
      }).catch((cause: unknown) => {
        if (current) setError(localErrorMessage(cause));
      });
    };

    attach(App.addListener('backButton', ({ canGoBack }) => {
      const openDetails = [...document.querySelectorAll<HTMLDetailsElement>('details[open]')].at(-1);
      const closeControl = document.querySelector<HTMLButtonElement>('button[data-offline-back-control]');
      const action = resolveOfflineBackAction({
        hasOpenDisclosure: !!openDetails,
        hasOpenGame: !!closeControl,
        canGoBack,
      });
      if (action === 'close-disclosure' && openDetails) {
        openDetails.open = false;
        return;
      }
      if (action === 'close-game' && closeControl) {
        closeControl.click();
        return;
      }
      if (action === 'navigate-back') window.history.back();
      else void App.exitApp();
    }));

    attach(App.addListener('appStateChange', async ({ isActive }) => {
      if (!isActive || refreshingAfterResume.current) return;
      refreshingAfterResume.current = true;
      try {
        await refresh(provider);
        setProgressRevision((revision) => revision + 1);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Local progress could not be refreshed.');
      } finally {
        refreshingAfterResume.current = false;
      }
    }));

    return () => {
      current = false;
      for (const handle of handles) void handle.remove();
    };
  }, [provider, refresh]);

  const runAction = useCallback(async (action: (dataProvider: SQLiteDataProvider) => Promise<void>) => {
    if (!provider || busy) return;
    setBusy(true);
    setError('');
    try {
      await action(provider);
    } catch (cause) {
      setError(localErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, [busy, provider]);

  const createProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runAction(async (dataProvider) => {
      const profile = await dataProvider.createProfile(profileName);
      setProfileName('');
      await refresh(dataProvider, profile.id);
    });
  };

  const chooseProfile = (profileId: string) => {
    void runAction(async (dataProvider) => {
      const slots = await dataProvider.listSaveSlots(profileId);
      if (!slots.length) throw new Error('This local profile has no save slots.');
      await dataProvider.selectSaveSlot(profileId, slots[0]!.id);
      await refresh(dataProvider, profileId);
    });
  };

  const createSlot = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!state.activeProfileId) return;
    void runAction(async (dataProvider) => {
      const slot = await dataProvider.createSaveSlot(state.activeProfileId!, saveName);
      await dataProvider.selectSaveSlot(state.activeProfileId!, slot.id);
      setSaveName('');
      await refresh(dataProvider, state.activeProfileId!);
    });
  };

  const chooseSlot = (slot: OfflineSaveSlot) => {
    if (!state.activeProfileId) return;
    void runAction(async (dataProvider) => {
      await dataProvider.selectSaveSlot(state.activeProfileId!, slot.id);
      await refresh(dataProvider, state.activeProfileId!);
    });
  };

  const exportSave = () => {
    if (!state.activeProfileId) return;
    void runAction(async (dataProvider) => {
      const archive = await dataProvider.exportProfile(state.activeProfileId!);
      const fileName = `beast-fusion-save-${new Date().toISOString().slice(0, 10)}.json`;
      const serialized = JSON.stringify(archive, null, 2);
      if (Capacitor.isNativePlatform()) {
        const result = await Filesystem.writeFile({
          path: fileName,
          data: serialized,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        await Share.share({
          title: 'Beast Fusion save',
          text: 'Keep this file as a backup of your local Beast Fusion progress.',
          files: [result.uri],
          dialogTitle: 'Save or share backup',
        });
        return;
      }

      const file = new File(
        [serialized],
        fileName,
        { type: 'application/json' },
      );
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        try {
          await navigator.share({
            title: 'Beast Fusion save',
            text: 'Keep this file as a backup of your local Beast Fusion progress.',
            files: [file],
          });
          return;
        } catch (cause) {
          if (cause instanceof DOMException && cause.name === 'AbortError') return;
          throw cause;
        }
      }

      const objectUrl = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    });
  };

  const importSave = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > MAX_OFFLINE_ACCOUNT_TRANSFER_BYTES) {
      setError('That save or account transfer file is too large to import.');
      return;
    }
    void runAction(async (dataProvider) => {
      let save: unknown;
      try {
        save = JSON.parse(await file.text()) as unknown;
      } catch {
        throw new Error('That file is not valid save data.');
      }
      const importedProfile = await importOfflineProfile(dataProvider, save);
      await refresh(dataProvider, importedProfile.id);
    });
  };

  const transferOnlineProgress = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!provider || busy || !transferConsent) return;
    setBusy(true);
    setError('');
    setTransferReport('');
    let temporaryClient: SupabaseClient | null = null;
    let transferRunOwnsCleanup = false;

    void (async () => {
      try {
        const [
          { createOneTimeTransferClient, getOneTimeTransferConfig },
          { importOnlineAccountToOffline },
        ] = await Promise.all([
          import('./lib/data-providers/one-time-transfer-client'),
          import('./lib/data-providers/offline-account-transfer-run'),
        ]);
        const config = getOneTimeTransferConfig();
        if (!config.url || !config.anonKey) {
          throw new Error('This APK does not include the optional one-time transfer connection. Local play and save import still work.');
        }
        temporaryClient = createOneTimeTransferClient(config.url, config.anonKey);
        const { data, error: signInError } = await temporaryClient.auth.signInWithPassword({
          email: transferEmail.trim(),
          password: transferPassword,
        });
        if (signInError) throw new Error(`Online sign-in failed: ${signInError.message}`);
        if (!data.user) throw new Error('The online account could not be verified.');

        transferRunOwnsCleanup = true;
        const result = await importOnlineAccountToOffline(temporaryClient, provider);
        setTransferEmail('');
        setTransferConsent(false);
        const missing = result.omissions.length
          ? ` Not included yet: ${result.omissions.join('; ')}.`
          : '';
        const sessionNote = result.credentialsCleared
          ? ' The temporary online session was cleared.'
          : ' The temporary client does not save sessions, but its in-memory sign-out did not confirm.';
        const completedReport =
          `A separate local profile was created. Your online account and existing local saves were not changed.${missing}${sessionNote}`;
        setTransferReport(completedReport);
        try {
          await refresh(provider, result.profile.id);
        } catch {
          setTransferReport(
            `${completedReport} The local copy was saved, but this screen could not reload it. Restart the app to open the new profile.`,
          );
        }
      } catch (cause) {
        setError(localErrorMessage(cause));
      } finally {
        if (temporaryClient && !transferRunOwnsCleanup) {
          await temporaryClient.auth.signOut({ scope: 'local' }).catch(() => undefined);
        }
        setTransferPassword('');
        setBusy(false);
      }
    })();
  };

  const activeProfile = state.profiles.find((profile) => profile.id === state.activeProfileId) ?? null;
  const activeSlot = state.slots.find((slot) => slot.id === state.activeSlotId) ?? null;
  const onAccountProgressChanged = useCallback(() => {
    if (!provider) return;
    void refresh(provider)
      .then(() => setProgressRevision((revision) => revision + 1))
      .catch((cause: unknown) => setError(localErrorMessage(cause)));
  }, [provider, refresh]);
  const refreshLocalProgress = useCallback(() => {
    setProgressRevision((revision) => revision + 1);
    if (provider && state.activeProfileId) void refresh(provider, state.activeProfileId);
  }, [provider, refresh, state.activeProfileId]);

  return (
    <main className="offline-shell">
      <div className="offline-orbit offline-orbit-one" aria-hidden="true" />
      <div className="offline-orbit offline-orbit-two" aria-hidden="true" />
      <section className="offline-panel" aria-labelledby="offline-title">
        <header className="offline-header">
          <div>
            <p className="offline-eyebrow">Independent Android edition</p>
            <h1 id="offline-title">Beast Fusion</h1>
          </div>
          <span className="offline-status"><span /> Local only</span>
        </header>

        <p className="offline-intro">
          Play and save locally with no sign-in or internet connection. An optional one-time transfer can copy supported progress from an existing online account.
        </p>

        {error && <div className="offline-error" role="alert">{error}</div>}
        <input
          ref={saveFileInput}
          className="offline-file-input"
          type="file"
          accept=".json,application/json"
          onChange={importSave}
          aria-label="Choose a Beast Fusion save file"
        />

        {loading ? (
          <div className="offline-loading" role="status">Opening local save storage…</div>
        ) : !provider ? (
          <div className="offline-card">
            <h2>Open the Android edition</h2>
            <p>SQLite saves are available inside the installed Android app.</p>
          </div>
        ) : !state.profiles.length ? (
          <form className="offline-card offline-form" onSubmit={createProfile}>
            <div>
              <p className="offline-eyebrow">First launch</p>
              <h2>Create a local player</h2>
              <p>This profile is stored privately on this device and is separate from your online account.</p>
            </div>
            <label htmlFor="offline-player-name">Player name</label>
            <input
              id="offline-player-name"
              autoComplete="nickname"
              maxLength={32}
              value={profileName}
              onChange={(event) => setProfileName(event.target.value)}
              placeholder="Choose a name"
              required
            />
            <button className="offline-primary" type="submit" disabled={busy || !profileName.trim()}>
              {busy ? 'Creating…' : 'Create local profile'}
            </button>
            <button
              className="offline-secondary"
              type="button"
              disabled={busy}
              onClick={() => saveFileInput.current?.click()}
            >
              Import a saved profile
            </button>
          </form>
        ) : (
          <div className="offline-content">
            <div className="offline-card offline-profile-card">
              <div className="offline-card-heading">
                <div>
                  <p className="offline-eyebrow">Local player</p>
                  <h2>{activeProfile?.username ?? 'Player'}</h2>
                  <p className="offline-profile-progress">
                    Level {activeProfile?.level ?? 1} · {(activeProfile?.total_xp ?? 0).toLocaleString()} account XP
                  </p>
                </div>
                <span className="offline-small-badge">Saved here</span>
              </div>
              {state.profiles.length > 1 && (
                <label className="offline-field">
                  <span>Player profile</span>
                  <select
                    value={state.activeProfileId ?? ''}
                    onChange={(event) => chooseProfile(event.target.value)}
                    disabled={busy}
                  >
                    {state.profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>{profile.username}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="offline-card">
              <div className="offline-card-heading">
                <div>
                  <p className="offline-eyebrow">Separate playthroughs</p>
                  <h2>Save slots</h2>
                </div>
                <span className="offline-count">{state.slots.length}</span>
              </div>
              <div className="offline-slot-list">
                {state.slots.map((slot) => {
                  const active = slot.id === state.activeSlotId;
                  return (
                    <button
                      className={`offline-slot${active ? ' is-active' : ''}`}
                      type="button"
                      key={slot.id}
                      aria-pressed={active}
                      onClick={() => chooseSlot(slot)}
                      disabled={busy}
                    >
                      <span className="offline-slot-icon" aria-hidden="true">{active ? '✓' : '·'}</span>
                      <span className="offline-slot-copy">
                        <strong>{slot.label}</strong>
                        <span>{active ? 'Active local save' : 'Tap to switch to this save'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <form className="offline-create-slot" onSubmit={createSlot}>
                <label htmlFor="offline-save-name">New save name</label>
                <div className="offline-input-row">
                  <input
                    id="offline-save-name"
                    maxLength={32}
                    value={saveName}
                    onChange={(event) => setSaveName(event.target.value)}
                    placeholder="For example, Challenge run"
                    required
                  />
                  <button type="submit" disabled={busy || !saveName.trim()}>
                    {busy ? 'Saving…' : 'Add save'}
                  </button>
                </div>
              </form>
              <div className="offline-save-actions">
                <button type="button" onClick={exportSave} disabled={busy}>
                  Export backup
                </button>
                <button
                  type="button"
                  onClick={() => saveFileInput.current?.click()}
                  disabled={busy}
                >
                  Import backup
                </button>
              </div>
            </div>

            <div className="offline-note">
              <strong>Progress is isolated</strong>
              <span>These local saves cannot change online cards, currency, or leaderboards.</span>
            </div>
            {provider && activeSlot && (
              <OfflineCollectionPanel
                provider={provider}
                slot={activeSlot}
                revision={progressRevision}
                onAccountProgressChanged={onAccountProgressChanged}
              />
            )}
            <details className="offline-online-limits">
              <summary>About features that need internet</summary>
              <p>
                Trophy Wars, Bible features, online rooms and PvP, trading, live leaderboards, cloud sync, and purchases are not included in this offline build yet.
                Local Battle Arena Duel, Blackjack, Beastdoku, Beast Peggle, Chess, Checkers, Connect Four, Word Rush, Animal Art Quiz, and Room Raids are playable.
                Local BFA card grading is available from the collection.
              </p>
            </details>
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Room Raids"
                description="Fight bundled bosses locally. Your raids and rewards stay in this save."
              >
                <OfflineRoomRaidPanel
                  key={`room-raids-${activeSlot.id}`}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Chess"
                description="Play a saved chess match against the local opponent."
              >
                <OfflineChessPanel
                  key={activeSlot.id}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Checkers"
                description="Play American Checkers against the local opponent."
              >
                <OfflineCheckersPanel
                  key={`checkers-${activeSlot.id}`}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Connect Four"
                description="Start a local match with a simulated opponent."
              >
                <OfflineConnectFourPanel
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Blackjack"
                description="Play Blackjack with local coins and saved round state."
              >
                <OfflineBlackjackPanel
                  key={`blackjack-${activeSlot.id}`}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Beastdoku"
                description="Solve locally generated Beastdoku puzzles and keep your progress on this device."
              >
                <OfflineBeastdokuPanel
                  key={`beastdoku-${activeSlot.id}`}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Beast Peggle"
                description="Play local Peggle boards and earn offline progression rewards."
              >
                <OfflineBeastPegglePanel
                  key={`beast-peggle-${activeSlot.id}`}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
            {provider && activeSlot && (
              <OfflineWordRushLauncher
                provider={provider}
                slot={activeSlot}
                progressRevision={progressRevision}
                onProgress={refreshLocalProgress}
              />
            )}
            {provider && activeSlot && (
              <OfflineFeatureLauncher
                title="Animal Art Quiz"
                description="Guess bundled animal art locally. Quiz progress is saved in this slot."
              >
                <OfflineAnimalQuizPanel
                  key={`animal-quiz-${activeSlot.id}`}
                  provider={provider}
                  slot={activeSlot}
                  progressRevision={progressRevision}
                  onProgress={refreshLocalProgress}
                />
              </OfflineFeatureLauncher>
            )}
          </div>
        )}
        {provider && !loading && (oneTimeTransferAvailable ? (
          <form className="offline-card offline-form offline-transfer-card" onSubmit={transferOnlineProgress}>
            <div>
              <p className="offline-eyebrow">Optional one-time copy</p>
              <h2>Transfer online progress</h2>
              <p>
                This creates a separate local profile. It does not change your online account or existing local saves.
              </p>
              <p>
                Supported so far: profile, cards, decks, wallet balances, basic pet levels/slots, breeding and active-care snapshots,
                unopened packs, graded packs, ranked items, treasures, card cosmetics, graded copies, and quest progress.
                Full Care Den activity/history, using transferred packs and treasures in local gameplay, avatar reward history,
                browser preferences, and game histories are not ready yet.
              </p>
            </div>
            {transferReport && <div className="offline-transfer-success" role="status">{transferReport}</div>}
            <label htmlFor="offline-transfer-email">Online account email</label>
            <input
              id="offline-transfer-email"
              type="email"
              autoComplete="username"
              maxLength={254}
              value={transferEmail}
              onChange={(event) => setTransferEmail(event.target.value)}
              required
            />
            <label htmlFor="offline-transfer-password">Online account password</label>
            <input
              id="offline-transfer-password"
              type="password"
              autoComplete="current-password"
              value={transferPassword}
              onChange={(event) => setTransferPassword(event.target.value)}
              required
            />
            <label className="offline-transfer-consent">
              <input
                type="checkbox"
                checked={transferConsent}
                onChange={(event) => setTransferConsent(event.target.checked)}
                required
              />
              <span>I understand this is a one-time partial copy and the listed data is not included yet.</span>
            </label>
            <button
              className="offline-secondary"
              type="submit"
              disabled={busy || !transferConsent || !transferEmail.trim() || !transferPassword}
            >
              {busy ? 'Copying progress…' : 'Sign in and copy progress'}
            </button>
            <p className="offline-transfer-note">
              Online access is used only after you submit this form. The temporary sign-in is not saved; all normal play stays offline.
            </p>
          </form>
        ) : (
          <div className="offline-card offline-transfer-card">
            <div>
              <p className="offline-eyebrow">Optional one-time copy</p>
              <h2>Transfer online progress</h2>
              <p>This APK was built without the optional transfer connection. Local play and save import still work.</p>
            </div>
          </div>
        ))}
      </section>
      <p className="offline-footer">Offline play · Optional one-time online transfer</p>
    </main>
  );
}
