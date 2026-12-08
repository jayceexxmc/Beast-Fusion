import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  OfflineCollectionCard,
  OfflineDataProvider,
  OfflinePetCompanion,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import { OFFLINE_RAID_DIFFICULTIES } from './lib/offline-raid-balance';
import {
  OFFLINE_ROOM_RAID_TEMPLATES,
  type OfflineRaidTemplate,
} from './lib/offline-raid-catalog';
import {
  attachOfflineRoomRaidClaim,
  createOfflineRoomRaidRun,
  isOfflineRoomRaidSave,
  offlineRoomRaidReward,
  offlineRoomRaidRewardPreview,
  strikeOfflineRoomRaid,
  type OfflineRoomRaidRun,
  type OfflineRoomRaidSave,
} from './lib/offline-room-raid-engine';

const RAID_SAVE_KEY = 'offline-room-raid-state';
const RAID_SAVE_VERSION = 1;
const difficultyById = new Map(OFFLINE_RAID_DIFFICULTIES.map((difficulty) => [difficulty.id, difficulty]));
const templateById = new Map(OFFLINE_ROOM_RAID_TEMPLATES.map((template) => [template.id, template]));

function stringValue(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function petLevel(pet: OfflinePetCompanion): number | null {
  const level = Number(pet.data.level);
  return Number.isSafeInteger(level) && level >= 1 ? level : null;
}

function cardName(card: OfflineCollectionCard | undefined): string {
  return card ? stringValue(card.card, 'name') || stringValue(card.card, 'shared_name') || 'Animal companion' : 'Animal companion';
}

function availablePet(pet: OfflinePetCompanion): boolean {
  return pet.data.exploration == null;
}

function elementsFor(card: OfflineCollectionCard): string[] {
  return [
    stringValue(card.card, 'element'),
    stringValue(card.card, 'secondary_element') || stringValue(card.card, 'secondaryElement'),
    stringValue(card.card, 'tertiary_element') || stringValue(card.card, 'tertiaryElement'),
  ].filter(Boolean);
}

function createEmptySave(): OfflineRoomRaidSave {
  return { version: RAID_SAVE_VERSION, currentRun: null, history: [] };
}

function RaidTemplateCard({
  template,
  disabled,
  onStart,
}: {
  template: OfflineRaidTemplate;
  disabled: boolean;
  onStart: (template: OfflineRaidTemplate) => void;
}) {
  const difficulty = difficultyById.get(template.defaultDifficultyId);
  if (!difficulty) return null;
  return (
    <article className="offline-room-raid-template" data-testid={`offline-room-raid-template-${template.id}`}>
      <div className="offline-room-raid-template-art">
        {template.backgroundArt && <img className="offline-room-raid-bg" src={`/${template.backgroundArt}`} alt="" />}
        <img className="offline-room-raid-boss" src={`/${template.bossArt}`} alt={`${template.name} raid boss`} loading="lazy" />
      </div>
      <div className="offline-room-raid-template-copy">
        <div className="offline-room-raid-template-heading">
          <h3>{template.name}</h3>
          <span>{difficulty.label}</span>
        </div>
        <p>{difficulty.baseHp.toLocaleString()} base HP · Admin-set difficulty</p>
        <p className="offline-room-raid-reward-copy">
          {difficulty.baseReward.coins.toLocaleString()} Coins · {difficulty.baseReward.accountXp.toLocaleString()} account XP
          · {difficulty.baseReward.petXp.toLocaleString()} pet XP · {difficulty.baseReward.fusionCells} Fusion Cells
        </p>
        {(template.petPills > 0 || template.cosmetics.length > 0) && (
          <p className="offline-room-raid-extras">
            {template.petPills > 0 ? `${template.petPills} Pet Pills` : ''}
            {template.petPills > 0 && template.cosmetics.length > 0 ? ' · ' : ''}
            {template.cosmetics.map((cosmetic) => cosmetic.name).join(' · ')}
          </p>
        )}
        <button type="button" onClick={() => onStart(template)} disabled={disabled}>
          Start local raid
        </button>
      </div>
    </article>
  );
}

export function OfflineRoomRaidPanel({
  provider,
  slot,
  progressRevision,
  onProgress,
}: {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  progressRevision: number;
  onProgress: () => void;
}) {
  const [pets, setPets] = useState<OfflinePetCompanion[]>([]);
  const [cards, setCards] = useState<OfflineCollectionCard[]>([]);
  const [save, setSave] = useState<OfflineRoomRaidSave>(createEmptySave);
  const [selectedPetId, setSelectedPetId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  const cardById = useMemo(() => new Map(cards.map((card) => [card.card_id, card])), [cards]);
  const readyPets = useMemo(() => pets.filter((pet) => availablePet(pet) && petLevel(pet) != null), [pets]);
  const currentRun = save.currentRun;
  const canStart = !currentRun || currentRun.status === 'claimed';
  const templates = OFFLINE_ROOM_RAID_TEMPLATES;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setLoadFailed(false);
    try {
      const [nextPets, nextCards, stored] = await Promise.all([
        provider.listPets(slot.id),
        provider.listCollectionCards(slot.id),
        provider.loadGameState<unknown>(slot.id, RAID_SAVE_KEY),
      ]);
      const nextSave = stored == null ? createEmptySave() : stored;
      if (!isOfflineRoomRaidSave(nextSave)) throw new Error('The saved local raid data is damaged.');
      const savedRuns = [nextSave.currentRun, ...nextSave.history].filter((run): run is OfflineRoomRaidRun => run != null);
      if (savedRuns.some((run) => !templateById.has(run.templateId))) {
        throw new Error('A saved raid uses a boss template that is not bundled in this app version.');
      }
      setPets(nextPets);
      setCards(nextCards);
      setSave(nextSave);
      const nextCardIds = new Set(nextCards.map((card) => card.card_id));
      setSelectedPetId((current) => current && nextPets.some((pet) =>
        pet.pet_id === current && availablePet(pet) && petLevel(pet) != null && nextCardIds.has(current))
        ? current
        : nextPets.find((pet) => availablePet(pet) && petLevel(pet) != null && nextCardIds.has(pet.pet_id))?.pet_id
          ?? nextPets.find((pet) => nextCardIds.has(pet.pet_id))?.pet_id
          ?? '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Local raid data could not be loaded.');
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [provider, slot.id]);

  useEffect(() => { void load(); }, [load, progressRevision]);

  const persist = async (next: OfflineRoomRaidSave) => {
    await provider.saveGameState(slot.id, RAID_SAVE_KEY, RAID_SAVE_VERSION, next, 'automatic');
    setSave(next);
  };

  const start = async (template: OfflineRaidTemplate) => {
    if (busyRef.current || loadFailed || !canStart) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const pet = readyPets.find((candidate) => candidate.pet_id === selectedPetId);
      const card = pet ? cardById.get(pet.pet_id) : undefined;
      if (!pet || !card) throw new Error('Choose an available companion saved in this local collection.');
      if (pet.data.exploration != null) throw new Error('A companion away exploring cannot join a raid.');
      const level = petLevel(pet);
      if (level == null) throw new Error('This companion has invalid level data and cannot join a raid.');
      const id = globalThis.crypto?.randomUUID?.();
      if (!id) throw new Error('This device could not create a local raid ID.');
      const nextRun = createOfflineRoomRaidRun(template, {
        id: pet.pet_id,
        name: cardName(card),
        level,
        category: stringValue(card.card, 'category') || 'Animal',
        rarity: stringValue(card.card, 'rarity') || 'Common',
        elements: elementsFor(card),
      }, id);
      await persist({
        version: RAID_SAVE_VERSION,
        currentRun: nextRun,
        history: (save.currentRun?.status === 'claimed'
          ? [save.currentRun, ...save.history]
          : save.history).slice(0, 10),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local raid could not be started.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const strike = async () => {
    if (busyRef.current || !currentRun || currentRun.status !== 'active') return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const template = templateById.get(currentRun.templateId);
      if (!template) throw new Error('The saved raid boss is no longer bundled.');
      const nextRun = strikeOfflineRoomRaid(currentRun, template);
      await persist({ ...save, currentRun: nextRun });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The squad strike could not be saved.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const claim = async () => {
    if (busyRef.current || !currentRun || currentRun.status !== 'defeated') return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const template = templateById.get(currentRun.templateId);
      if (!template) throw new Error('The saved raid boss is no longer bundled.');
      const rewards = offlineRoomRaidReward(currentRun, template);
      if (!rewards) throw new Error('This local raid does not have a claimable victory reward.');
      const receipt = await provider.claimOfflineRoomRaidReward({
        slotId: slot.id,
        raidRunId: currentRun.id,
        petId: currentRun.playerPet.id,
        rewards,
      });
      const claimedRun = attachOfflineRoomRaidClaim(currentRun, receipt);
      await persist({ ...save, currentRun: claimedRun });
      onProgress();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local raid reward could not be claimed.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const currentTemplate = currentRun ? templateById.get(currentRun.templateId) : undefined;
  const currentDifficulty = currentRun ? difficultyById.get(currentRun.difficultyId) : undefined;
  const rewardPreview = currentRun && currentTemplate
    ? offlineRoomRaidRewardPreview(currentRun, currentTemplate)
    : null;
  const remainingHp = currentRun ? Math.max(0, currentRun.maxHp - currentRun.totalDamage) : 0;
  const hpPercent = currentRun ? (remainingHp / currentRun.maxHp) * 100 : 100;
  const eligiblePets = pets.filter((pet) => cardById.has(pet.pet_id));

  return (
    <section className="offline-card offline-room-raid" aria-labelledby="offline-room-raid-title">
      <div className="offline-room-raid-heading">
        <div>
          <p className="offline-eyebrow">Offline squad simulation · Local only</p>
          <h2 id="offline-room-raid-title">Room Raids</h2>
          <p>Choose one of the bundled bosses. Simulated teammates join the fight, raise its HP, and add a reward bonus. They never claim rewards.</p>
        </div>
        <span className="offline-room-raid-lock-note">Difficulty is fixed by each template</span>
      </div>

      {loading ? (
        <div className="offline-room-raid-message" role="status">Loading local raid data…</div>
      ) : loadFailed ? (
        <div className="offline-room-raid-message" role="alert">
          Your saved raid could not be read. It was not replaced; use the profile backup to recover your save.
        </div>
      ) : (
        <>
          {eligiblePets.length > 0 && (
            <label className="offline-room-raid-pet-picker">
              <span>Companion</span>
              <select
                value={selectedPetId}
                onChange={(event) => setSelectedPetId(event.target.value)}
                disabled={busy || !canStart}
              >
                {eligiblePets.map((pet) => {
                  const card = cardById.get(pet.pet_id);
                  return (
                    <option key={pet.pet_id} value={pet.pet_id} disabled={!availablePet(pet) || petLevel(pet) == null}>
                      {cardName(card)} · Level {petLevel(pet) ?? 'Unavailable'}{!availablePet(pet) ? ' · Exploring' : ''}
                    </option>
                  );
                })}
              </select>
            </label>
          )}

          {currentRun && currentTemplate && (
            <article className="offline-room-raid-active" data-testid="offline-room-raid-active">
              <div className="offline-room-raid-active-art">
                {currentTemplate.backgroundArt && <img className="offline-room-raid-bg" src={`/${currentTemplate.backgroundArt}`} alt="" />}
                <img className="offline-room-raid-boss" src={`/${currentTemplate.bossArt}`} alt={`${currentTemplate.name} raid boss`} />
              </div>
              <div className="offline-room-raid-active-main">
                <div className="offline-room-raid-active-heading">
                  <div>
                    <p className="offline-eyebrow">{currentDifficulty?.label} · Admin-set tier</p>
                    <h3>{currentTemplate.name}</h3>
                  </div>
                  <span className={`offline-room-raid-status is-${currentRun.status}`}>
                    {currentRun.status === 'active' ? 'In progress' : currentRun.status === 'defeated' ? 'Defeated' : 'Reward claimed'}
                  </span>
                </div>
                <div className="offline-room-raid-health" aria-label={`${remainingHp.toLocaleString()} boss HP remaining`}>
                  <div className="offline-room-raid-health-copy">
                    <strong>{remainingHp.toLocaleString()} HP</strong>
                    <span>of {currentRun.maxHp.toLocaleString()}</span>
                  </div>
                  <div className="offline-room-raid-health-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hpPercent)}>
                    <i style={{ width: `${hpPercent}%` }} />
                  </div>
                </div>
                <div className="offline-room-raid-roster">
                  <div className="offline-room-raid-roster-player">
                    <strong>You · {currentRun.playerPet.name}</strong>
                    <span>Level {currentRun.playerPet.level} · {currentRun.playerDamage.toLocaleString()} damage</span>
                  </div>
                  {currentRun.bots.map((bot) => (
                    <div className="offline-room-raid-roster-bot" key={bot.id}>
                      <strong>{bot.name} <small>SIMULATED</small></strong>
                      <span>{bot.petName} · Level {bot.petLevel} · {bot.damage.toLocaleString()} damage</span>
                    </div>
                  ))}
                </div>
                <p className="offline-room-raid-round-note">
                  Each squad strike represents 10 seconds of attacks. {currentRun.rounds} {currentRun.rounds === 1 ? 'round' : 'rounds'} completed.
                  {rewardPreview && ` ${rewardPreview.bonusPercent}% shared reward bonus.`}
                </p>
                {currentRun.status === 'active' && (
                  <button type="button" className="offline-room-raid-strike" onClick={() => void strike()} disabled={busy}>
                    {busy ? 'Saving strike…' : 'Strike with squad'}
                  </button>
                )}
                {currentRun.status === 'defeated' && (
                  <button type="button" className="offline-room-raid-claim" onClick={() => void claim()} disabled={busy}>
                    {busy ? 'Saving rewards…' : 'Claim raid rewards'}
                  </button>
                )}
                {currentRun.status === 'claimed' && currentRun.claimReceipt && (
                  <div className="offline-room-raid-claimed" role="status">
                    <strong>Rewards saved locally</strong>
                    <span>
                      +{currentRun.claimReceipt.coins.toLocaleString()} Coins · +{currentRun.claimReceipt.accountXp.toLocaleString()} account XP
                      · +{currentRun.claimReceipt.petXp.toLocaleString()} pet XP · +{currentRun.claimReceipt.fusionCells} Fusion Cells
                      {currentRun.claimReceipt.petPills > 0 ? ` · +${currentRun.claimReceipt.petPills} Pet Pills` : ''}
                    </span>
                    {currentRun.claimReceipt.levelUpCoins > 0 && <span>Includes {currentRun.claimReceipt.levelUpCoins} Coins from account level-ups.</span>}
                    {currentRun.claimReceipt.cosmetics.length > 0 && <span>Cosmetics added to your local inventory: {currentRun.claimReceipt.cosmetics.map(({ name }) => name).join(', ')}.</span>}
                  </div>
                )}
              </div>
            </article>
          )}

          {!currentRun || currentRun.status === 'claimed' ? (
            <>
              <h3 className="offline-room-raid-list-title">
                {currentRun?.status === 'claimed' ? 'Choose another boss' : 'Choose a raid boss'}
              </h3>
              {eligiblePets.length === 0 ? (
                <div className="offline-room-raid-message">
                  Add an animal companion to your local collection before starting a raid.
                </div>
              ) : readyPets.length === 0 ? (
                <div className="offline-room-raid-message">
                  Your companions are away exploring. Return one before starting a raid.
                </div>
              ) : (
                <div className="offline-room-raid-template-grid">
                  {templates.map((template) => (
                    <RaidTemplateCard
                      key={template.id}
                      template={template}
                      disabled={busy || !canStart || !selectedPetId || !readyPets.some((pet) => pet.pet_id === selectedPetId)}
                      onStart={(selected) => void start(selected)}
                    />
                  ))}
                </div>
              )}
            </>
          ) : null}

          {save.history.length > 0 && (
            <details className="offline-room-raid-history">
              <summary>Previous local raids ({save.history.length})</summary>
              <ul>
                {save.history.slice(0, 5).map((previous) => (
                  <li key={previous.id}>
                    {templateById.get(previous.templateId)?.name ?? 'Raid boss'} · {previous.difficultyId}
                    {previous.claimReceipt ? ' · Rewards claimed' : ' · Completed'}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {error && <p className="offline-error" role="alert">{error}</p>}
    </section>
  );
}
