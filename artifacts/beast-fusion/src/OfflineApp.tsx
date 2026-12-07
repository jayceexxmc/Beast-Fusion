import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { OfflineWordRushLauncher } from './OfflineWordRushLauncher';
import { OfflineConnectFourPanel } from './OfflineConnectFourPanel';
import { OfflineCheckersPanel } from './OfflineCheckersPanel';
import { OfflineChessPanel } from './OfflineChessPanel';
import { OfflineRaidCatalogPanel } from './OfflineRaidCatalogPanel';
import type { OfflinePlayerProfile, OfflineSaveSlot } from './lib/data-providers/contracts';
import { openSQLiteDataProvider } from './lib/data-providers/native-sqlite';
import { MAX_OFFLINE_SAVE_ARCHIVE_BYTES } from './lib/data-providers/offline-save-archive';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import { resolveOfflineBackAction } from './lib/offline-navigation';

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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progressRevision, setProgressRevision] = useState(0);
  const saveFileInput = useRef<HTMLInputElement>(null);
  const refreshingAfterResume = useRef(false);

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
    if (file.size > MAX_OFFLINE_SAVE_ARCHIVE_BYTES) {
      setError('That save file is too large to import.');
      return;
    }
    void runAction(async (dataProvider) => {
      let save: unknown;
      try {
        save = JSON.parse(await file.text()) as unknown;
      } catch {
        throw new Error('That file is not valid save data.');
      }
      const importedProfile = await dataProvider.importProfile(save);
      await refresh(dataProvider, importedProfile.id);
    });
  };

  const activeProfile = state.profiles.find((profile) => profile.id === state.activeProfileId) ?? null;
  const activeSlot = state.slots.find((slot) => slot.id === state.activeSlotId) ?? null;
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
          Your offline saves stay on this device. No sign-in or internet connection is required.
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
            <details className="offline-online-limits">
              <summary>About features that need internet</summary>
              <p>
                Online rooms and PvP, trading, live leaderboards, account sign-in or cloud sync, and purchases are not available in this local edition.
                Only the offline games shown below are playable here; other game systems are not included yet.
              </p>
            </details>
            <OfflineRaidCatalogPanel />
            {provider && activeSlot && (
              <OfflineChessPanel
                key={activeSlot.id}
                provider={provider}
                slot={activeSlot}
                progressRevision={progressRevision}
                onProgress={refreshLocalProgress}
              />
            )}
            {provider && activeSlot && (
              <OfflineCheckersPanel
                key={`checkers-${activeSlot.id}`}
                provider={provider}
                slot={activeSlot}
                progressRevision={progressRevision}
                onProgress={refreshLocalProgress}
              />
            )}
            {provider && activeSlot && (
              <OfflineConnectFourPanel
                provider={provider}
                slot={activeSlot}
                progressRevision={progressRevision}
                onProgress={refreshLocalProgress}
              />
            )}
            {provider && activeSlot && (
              <OfflineWordRushLauncher
                provider={provider}
                slot={activeSlot}
                progressRevision={progressRevision}
                onProgress={refreshLocalProgress}
              />
            )}
          </div>
        )}
      </section>
      <p className="offline-footer">Local save system · No network access needed</p>
    </main>
  );
}
