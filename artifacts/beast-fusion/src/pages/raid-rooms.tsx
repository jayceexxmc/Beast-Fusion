import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRaidBossMusic } from '@/lib/raid-music-state';
import { raidCosmeticKeys } from '@/lib/raid-rooms-db';
import { useGameVictory } from '@/components/game-audio';
import { Link, useLocation, useSearch } from 'wouter';
import { ArrowLeft, Clock3, DoorOpen, Flag, Heart, KeyRound, Lock, Plus, RefreshCw, Swords, Trophy, Users } from 'lucide-react';
import { requireDb, type ElementType } from '@/lib/beast-db';
import { DEFAULT_ROOM_RAID_DIFFICULTY, roomRaidAction, roomRaidBoard, roomRaidProjectedHp, roomRaidRewardsForDifficulty, roomRaidRewardPreview, roomRaidState, type RoomRaid, type RoomRaidBoard, type RoomRaidPet, type RoomRaidRewards, type RoomRaidState, type RoomRaidTemplate } from '@/lib/raid-rooms-db';
import { errText, fmtLeft, useNow } from '@/lib/raid-ui';
import { useRaidTapQueue } from '@/lib/use-raid-tap-queue';
import { RaidArt } from '@/components/raid-art';
import { RaidCriticalCallout, useRaidCriticalCallout } from '@/components/raid-critical-callout';
import { RaidAssaultScene } from '@/components/raid-assault-scene';
import { RoomFriendInviteButton } from '@/components/room-friend-invite';
import { CompletionBonus } from '@/components/completion-bonus';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { HumanMatchBonusNote, HumanRewardMultiplierDisclosure } from '@/components/human-match-reward';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { useEconomy } from '@/components/economy-provider';
import '@/pages/raid.css';
import './raid-rooms.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const POLL = 10000;

function multiplier(els: ElementType[], boosted: ElementType[]) { return els.reduce((m, e) => (boosted.includes(e) ? m * 2 : m), 1); }
function perTap(pet: { level: number; elements: ElementType[]; damage_multiplier?: number }, boosted: ElementType[]) { return pet.level * multiplier(pet.elements, boosted) * (pet.damage_multiplier ?? 1); }
function tapFormula(pet: { level: number; elements: ElementType[]; damage_multiplier?: number }, boosted: ElementType[]) {
  const elementMultiplier = multiplier(pet.elements, boosted);
  return `Level ${pet.level} × ${elementMultiplier} elemental multiplier${pet.damage_multiplier === 1.5 ? ' × 1.5 Mythical Animal bonus' : ''}`;
}

function Rewards({ r, testId }: { r: RoomRaidRewards; testId?: string }) {
  return <>
    <div className="rr-reward" data-testid={testId}>
      <span>{r.coins.toLocaleString()} coins</span><span><FusionCellIcon size={16} /> {r.cells.toLocaleString()} fusion cells</span><span>{r.account_xp.toLocaleString()} account XP</span>
      <span>{r.pet_xp.toLocaleString()} pet XP</span><span>{r.pet_pills.toLocaleString()} pet pills</span>
      {r.catalog_card && <span>Animal card: {r.catalog_card.name}</span>}
      {raidCosmeticKeys(r).map(key => <span key={key}>Cosmetic: {r.cosmetics?.find(item => item.key === key)?.name ?? key}</span>)}<span>Exclusive variant</span>
    </div>
    {(r.coins > 0 || r.account_xp > 0) && <HumanRewardMultiplierDisclosure receipt={r} testId="text-room-raid-reward-multipliers" />}
  </>;
}

/* Polling with stale-response discard. Clears on logout and unmount. */
function usePoll<T>(fn: (() => Promise<T>) | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const gen = useRef(0); const fnRef = useRef(fn); fnRef.current = fn;
  const load = useCallback(async () => {
    const f = fnRef.current; if (!f) return;
    const my = ++gen.current;
    try { const d = await f(); if (my !== gen.current) return; setData(d); setError(''); const st = (d as { server_time?: string })?.server_time; if (st) setOffset(new Date(st).getTime() - Date.now()); }
    catch (e) { if (my === gen.current) setError(errText(e)); }
    finally { if (my === gen.current) setLoading(false); }
  }, []);
  const active = !!fn;
  const key = fn ? fn.toString() : '';
  useEffect(() => {
    if (!active) return;
    setLoading(true); setData(null); void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL);
    const vis = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { gen.current++; clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [active, key, load]);
  const clear = useCallback(() => { gen.current++; setData(null); }, []);
  return { data, error, loading, offset, reload: load, clear };
}

function useLogoutClear(clear: () => void) {
  const ref = useRef(clear); ref.current = clear;
  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null;
    try { sub = requireDb().auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') ref.current(); }).data.subscription; } catch { /* no db */ }
    return () => { sub?.unsubscribe(); ref.current(); };
  }, []);
}

/* Keeps request ids stable for identical payloads so uncertain retries never apply twice. */
function useRequestIds() {
  const ref = useRef<{ key: string; id: ReturnType<typeof crypto.randomUUID> } | null>(null);
  return {
    get: (key: string) => { if (!ref.current || ref.current.key !== key) ref.current = { key, id: crypto.randomUUID() }; return ref.current.id; },
    done: () => { ref.current = null; },
  };
}

function PetPicker({ pets, value, onPick, boosted }: { pets: RoomRaidPet[]; value: string | null; onPick: (id: string) => void; boosted: ElementType[] }) {
  const ok = pets.filter((p) => p.level >= 2);
  if (!ok.length) return <div className="empty-state" style={{ padding: 16 }} data-testid="empty-rr-pets"><h3>No level 2+ pets</h3><p>Raise an Animal or Fusion to level 2 in the Care Den first.</p><Link href="/minigames/care" className="btn secondary" data-testid="link-rr-care"><Heart size={15} />Care Den</Link></div>;
  return <div className="raid-picks" role="radiogroup" aria-label="Choose a pet">{ok.map((p) => {
    const busy = !!p.assigned_room;
    return <button key={p.id} type="button" role="radio" aria-checked={value === p.id} disabled={busy} className={`raid-pick ${value === p.id ? 'on' : ''}`} onClick={() => onPick(p.id)} data-testid={`button-rr-pet-${p.id}`}>
      <RaidArt path={p.image_path} label={p.name} small /><div style={{ minWidth: 0 }}><b>{p.name}</b><span>Lv {p.level} · {perTap(p, boosted).toLocaleString()} damage per tap{p.damage_multiplier === 1.5 ? ' · Mythical Animal +50%' : ''}</span><div>{p.elements.map((e) => <span key={e} className={`raid-el ${boosted.includes(e) ? 'boosted' : ''}`}>{e}</span>)}{busy && <span> in another room</span>}</div></div>
    </button>;
  })}</div>;
}

function Modal({ title, onClose, children, testId, className = '' }: { title: string; onClose: () => void; children: React.ReactNode; testId: string; className?: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return createPortal(
    <div className="rr-modal-back" onClick={onClose}><div className={`rr-modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} data-testid={testId}><header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><h3>{title}</h3><button type="button" className="btn secondary" onClick={onClose}><ArrowLeft size={15} />Back</button></header>{children}</div></div>,
    document.body,
  );
}

function CreateDialog({ template, board, close, done }: { template: RoomRaidTemplate; board: RoomRaidBoard; close: () => void; done: (id: string) => void }) {
  const [title, setTitle] = useState(`${template.name} camp`);
  const [vis, setVis] = useState<'public' | 'private'>('public');
  const [pet, setPet] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const req = useRequestIds();
  const selectedPet = board.pets.find((candidate) => candidate.id === pet) ?? null;
  const difficulty = template.default_difficulty ?? DEFAULT_ROOM_RAID_DIFFICULTY;
  const selectedDifficulty = board.difficulties.find((candidate) => candidate.id === difficulty) ?? null;
  const projectedHp = selectedPet && selectedDifficulty
    ? roomRaidProjectedHp(selectedDifficulty, [selectedPet.level])
    : null;
  const difficultyRewards = selectedDifficulty
    ? roomRaidRewardsForDifficulty(template.rewards, selectedDifficulty)
    : null;
  const rewardPreview = selectedPet && difficultyRewards
    ? roomRaidRewardPreview(difficultyRewards, 1, selectedPet.level)
    : null;
  const submit = async () => {
    if (!pet) return setErr('Choose a pet.');
    const t = title.trim(); if (!t || t.length > 48) return setErr('Title must be 1 to 48 characters.');
    const payload = { template_id: template.id, card_id: pet, visibility: vis, title: t };
    setBusy(true); setErr('');
    try { const r = await roomRaidAction('create', payload, req.get(JSON.stringify(payload))); req.done(); done(r.room_id); }
    catch (e) { setErr(`${errText(e)} Retrying reuses the same request.`); } finally { setBusy(false); }
  };
  return <Modal title={`Open a room: ${template.name}`} onClose={close} testId="dialog-rr-create">
    <label className="field"><span>Room title</span><input className="input" value={title} maxLength={48} onChange={(e) => setTitle(e.target.value)} data-testid="input-rr-title" /></label>
    <div className="field"><span>Visibility</span><div style={{ display: 'flex', gap: 6 }}>{(['public', 'private'] as const).map((v) => <button key={v} type="button" className={`rr-chip ${vis === v ? 'on' : ''}`} aria-pressed={vis === v} onClick={() => setVis(v)} data-testid={`button-rr-vis-${v}`}>{v === 'public' ? <Users size={13} /> : <Lock size={13} />}{v === 'public' ? 'Public, joinable by ID' : 'Private, invite code'}</button>)}</div></div>
     <div className="field"><span>Raid difficulty · set by admin</span><div className="rr-chip on" aria-label={`Fixed raid difficulty: ${selectedDifficulty?.label ?? 'unavailable'}`} data-testid="text-rr-fixed-difficulty">{selectedDifficulty?.label ?? 'Unavailable'}</div></div>
    <p className="row-sub" data-testid="text-rr-difficulty-preview">
      {selectedDifficulty && selectedPet
         ? `Admin-set ${selectedDifficulty.label}: ${selectedDifficulty.base_hp.toLocaleString()} base HP + ${selectedPet.level.toLocaleString()} pet levels × ${selectedDifficulty.hp_per_pet_level.toLocaleString()} = ${projectedHp?.toLocaleString()} starting HP. Players cannot change this tier. Each distinct player who joins adds HP from their pet's snapshotted level.`
        : selectedDifficulty
           ? `Admin-set ${selectedDifficulty.label} starts at ${selectedDifficulty.base_hp.toLocaleString()} HP plus ${selectedDifficulty.hp_per_pet_level.toLocaleString()} HP per joined pet level. Players cannot change this tier. Choose your pet to see the projection.`
          : 'Raid difficulty settings are unavailable. Refresh the Raid page before opening a room.'}
    </p>
    {selectedDifficulty && <p className="row-sub" data-testid="text-rr-difficulty-base-rewards">
      Base rewards: {selectedDifficulty.base_rewards.coins.toLocaleString()} coins, {selectedDifficulty.base_rewards.account_xp.toLocaleString()} account XP, {selectedDifficulty.base_rewards.pet_xp.toLocaleString()} pet XP, and {selectedDifficulty.base_rewards.cells} Fusion Cells.
    </p>}
    <HumanMatchBonusNote testId="notice-room-raid-human-match-bonus" />
    <p className="row-sub" data-testid="text-rr-player-reward-bonus">Each additional distinct player adds 20% of the difficulty’s base coins, account XP, and pet XP for every eligible contributor. Your pet also adds 20% per completed 50 levels. These bonuses add together; Fusion Cells and other loot are unchanged.</p>
    <PetPicker pets={board.pets} value={pet} onPick={setPet} boosted={template.boosted_elements} />
    {rewardPreview && <div className="soft-panel" data-testid="section-rr-create-reward-preview">
      <strong>Your starting reward estimate · +{rewardPreview.raid_reward_bonus_percent}% raid bonus</strong>
      <Rewards r={rewardPreview} />
       <p className="row-sub">Admin-selected cosmetics, pet pills, and any specific animal-card reward remain included. Future distinct joiners increase the reward bonus for everyone.</p>
    </div>}
    {err && <div className="notice error" role="alert" data-testid="error-rr-create">{err}</div>}
    <div className="rr-actions"><button className="btn ghost" onClick={close} data-testid="button-rr-create-cancel">Cancel</button><button className="btn" disabled={busy} onClick={() => void submit()} data-testid="button-rr-create-submit">{busy ? 'Opening...' : 'Open room'}</button></div>
  </Modal>;
}

function SummonDialog({ template, board, close, done }: { template: RoomRaidTemplate; board: RoomRaidBoard; close: () => void; done: (id: string) => void }) {
  const [pet, setPet] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const { state: economy, loading: walletLoading, reload } = useEconomy();
  const req = useRequestIds();
  const canPay = !walletLoading && !!economy && economy.balance >= 10000;
  const submit = async () => {
    if (!pet) return setErr('Choose a pet.');
    if (!canPay) return setErr('Summoning this raid costs 10,000 coins.');
    const payload = { template_id: template.id, card_id: pet, visibility: 'private', summon: true };
    setBusy(true); setErr('');
    try {
      const r = await roomRaidAction('create', payload, req.get(JSON.stringify(payload)));
      req.done();
      void reload();
      done(r.room_id);
    } catch (e) { setErr(`${errText(e)} Retrying reuses the same request.`); }
    finally { setBusy(false); }
  };
  return <Modal title={`Summon ${template.name}`} onClose={close} testId="dialog-rr-summon">
    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
      <RaidArt path={template.variant.image_path} label={template.variant.label} />
      <div style={{ minWidth: 0 }}><div className="eyebrow">Past raid reward</div><b>{template.variant.label}</b><div className="row-sub">For {template.variant.parent_name}</div><div className="row-sub">Boss: {template.boss.name}</div></div>
    </div>
    <div className="notice" role="note" style={{ marginTop: 10 }} data-testid="notice-rr-summon-cost">
      Summoning costs 10,000 coins and opens a private raid with exactly 1,000,000 HP. Share its invite code with friends; each entry costs 2,000 coins. Fees are not refunded if the raid is abandoned. The variant is awarded to eligible contributors after victory.
    </div>
    <p className="row-sub">Your balance: {economy?.balance.toLocaleString() ?? (walletLoading ? 'loading…' : 'unavailable')} coins.</p>
    <PetPicker pets={board.pets} value={pet} onPick={setPet} boosted={template.boosted_elements} />
    {err && <div className="notice error" role="alert" data-testid="error-rr-summon">{err}</div>}
    <div className="rr-actions"><button className="btn ghost" onClick={close} data-testid="button-rr-summon-cancel">Cancel</button><button className="btn" disabled={busy || !pet || !canPay} onClick={() => void submit()} data-testid="button-rr-summon-submit">{busy ? 'Summoning…' : 'Pay 10,000 coins & summon'}</button></div>
  </Modal>;
}

function JoinDialog({ initial, board, close, done }: { initial: { room?: string; code?: string }; board: RoomRaidBoard; close: () => void; done: (id: string) => void }) {
  const [mode, setMode] = useState<'id' | 'code'>(initial.code ? 'code' : 'id');
  const [value, setValue] = useState(initial.code ?? initial.room ?? '');
  const [pet, setPet] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const { state: economy, reload } = useEconomy();
  const req = useRequestIds();
  const room = board.public_rooms.find((r) => r.id === value.trim());
  const selectedPet = board.pets.find((candidate) => candidate.id === pet) ?? null;
  const selectedDifficulty = room?.raid.difficulty
    ? board.difficulties.find((candidate) => candidate.id === room.raid.difficulty) ?? null
    : null;
  const projectedJoinHp = room && selectedDifficulty && selectedPet
    ? room.max_hp + selectedDifficulty.hp_per_pet_level * selectedPet.level
    : null;
  const joinRewardPreview = room && selectedDifficulty && selectedPet
    ? roomRaidRewardPreview(
      room.raid.rewards,
      (room.reward_participant_count ?? room.participant_count) + 1,
      selectedPet.level,
    )
    : null;
  const submit = async () => {
    const v = value.trim(); if (!v) return setErr(mode === 'id' ? 'Enter a room ID.' : 'Enter an invite code.');
    if (!pet) return setErr('Choose a pet.');
    const payload = mode === 'id' ? { room_id: v, card_id: pet } : { code: v.toUpperCase(), card_id: pet };
    setBusy(true); setErr('');
    try { const r = await roomRaidAction('join', payload, req.get(JSON.stringify(payload))); req.done(); void reload(); done(r.room_id); }
    catch (e) { setErr(`${errText(e)} Retrying reuses the same request.`); } finally { setBusy(false); }
  };
  return <Modal title="Join a room" onClose={close} testId="dialog-rr-join" className="rr-modal-join">
    <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}><button className={`rr-chip ${mode === 'id' ? 'on' : ''}`} aria-pressed={mode === 'id'} onClick={() => setMode('id')} data-testid="button-rr-join-mode-id"><Users size={13} />Public room ID</button><button className={`rr-chip ${mode === 'code' ? 'on' : ''}`} aria-pressed={mode === 'code'} onClick={() => setMode('code')} data-testid="button-rr-join-mode-code"><KeyRound size={13} />Private code</button></div>
    <label className="field"><span>{mode === 'id' ? 'Room ID' : 'Invite code'}</span><input className="input" value={value} onChange={(e) => setValue(e.target.value)} autoCapitalize={mode === 'code' ? 'characters' : 'off'} data-testid="input-rr-join" /></label>
    {room && <p className="row-sub">{room.title} · {room.raid.name}</p>}
    {room?.raid.difficulty && selectedDifficulty && <div className="soft-panel" data-testid="section-rr-join-preview">
      <strong>{selectedDifficulty.label} room preview</strong>
      <p className="row-sub">{room.total_pet_levels ?? 0} pet levels joined · {room.max_hp.toLocaleString()} max HP now{projectedJoinHp === null ? '' : ` · ${projectedJoinHp.toLocaleString()} max HP after joining`}</p>
      {joinRewardPreview && <>
        <p className="row-sub">Your estimate adds +{joinRewardPreview.raid_reward_bonus_percent}% to configured coins and XP, including the +20% share for joining.</p>
        <Rewards r={joinRewardPreview} />
      </>}
    </div>}
    {mode === 'code' && !room && <p className="row-sub">Private-room details are checked by the server when you join. It will calculate your pet-level HP increase and reward bonus from the saved room roster.</p>}
     {mode === 'code' && <p className="row-sub" data-testid="text-rr-summon-entry-fee">Private summoned raids charge 2,000 coins per entry; ordinary rooms are free. Your balance is {economy?.balance.toLocaleString() ?? 'loading'} coins.</p>}
     <HumanMatchBonusNote testId="notice-room-raid-join-human-match-bonus" />
    <PetPicker pets={board.pets} value={pet} onPick={setPet} boosted={room?.raid.boosted_elements ?? []} />
    {err && <div className="notice error" role="alert" data-testid="error-rr-join">{err}</div>}
    <div className="rr-actions"><button className="btn ghost" onClick={close} data-testid="button-rr-join-cancel">Cancel</button><button className="btn" disabled={busy} onClick={() => void submit()} data-testid="button-rr-join-submit">{busy ? 'Joining...' : 'Join with pet'}</button></div>
  </Modal>;
}

function RoomTile({ r, onOpen, mine }: { r: RoomRaid; onOpen: () => void; mine?: boolean }) {
  const left = Math.max(0, r.max_hp - r.total_damage);
  return <button type="button" className="rr-tent" onClick={onOpen} data-testid={`card-rr-room-${r.id}`}>
    <RaidArt path={r.raid.boss.image_path} label={r.raid.boss.name} small />
     <div style={{ minWidth: 0 }}><b>{r.title}</b><div className="rr-meta">{r.raid.boss.name} · {r.participant_count} raiders · {r.summoned ? 'summoned · private' : r.visibility}{r.raid.difficulty ? ` · ${r.raid.difficulty} · ${r.total_pet_levels ?? 0} pet levels · +${Math.max(0, (r.reward_participant_count ?? r.participant_count) - 1) * 20}% team reward` : ''}{mine ? ` · ${r.status}` : ''}</div>
      <div className="rr-hp" aria-label={`${left.toLocaleString()} of ${r.max_hp.toLocaleString()} HP left`}><i style={{ transform: `scaleX(${r.max_hp ? left / r.max_hp : 0})` }} /></div>
      <div className="rr-meta">{left.toLocaleString()} / {r.max_hp.toLocaleString()} HP</div></div>
  </button>;
}

export function Rules({ t, summoned }: { t?: RoomRaidTemplate; summoned?: boolean }) {
  const o = t?.injury_odds;
  return <section className="raid-card raid-rules rr-section" data-testid="section-rr-rules"><h3>Room raid rules and odds</h3>
    {o && <div className="rr-odds" data-testid="text-rr-odds"><div>Fatigued {o.fatigued}%</div><div>Injured {o.injured}%</div><div>Wounded {o.wounded}%</div><div>No injury {Math.max(0, 100 - o.fatigued - o.injured - o.wounded).toFixed(2).replace(/\.?0+$/, '')}%</div></div>}
     {summoned && <div className="notice" data-testid="notice-rr-summoned-rules">This is a private past raid with fixed 1,000,000 HP and a fixed coin reward. Joining does not scale either amount. The host paid 10,000 coins; each new entry costs 2,000 coins. Share the invite code shown above.</div>}
    <ol>
      <li>Open a room from a catalog boss with one of your Care Den pets at level 2 or higher. Rooms are public (joinable by room ID) or private (joinable by invite code). You may be in several rooms at once, but each pet can be in only one active room. Raiding never changes your Care Den pet.</li>
       <li>You may participate in each catalog boss raid once, across all rooms. Joining counts even if you later resign, and the limit also applies to summoned past raids.</li>
        <li>{summoned
          ? 'Summoned past raids have fixed HP and coin rewards; joining does not increase either. Resigning and rejoining never adds either again.'
          : t?.difficulty
            ? `This ${t.difficulty} room starts at its difficulty base HP plus HP for the joined pets’ snapshotted levels. Each new distinct member adds HP based on their selected pet level; resigning does not remove it.`
            : 'New rooms use one of five difficulty tiers: base HP plus HP for each distinct joined pet level. Older rooms keep their saved HP and reward rules.'}</li>
       {!summoned && <li data-testid="text-rr-public-xp-rule">{t?.difficulty
         ? 'Each additional distinct player adds 20% of the configured coins, account XP and pet XP for every eligible contributor. Each player also gets 20% per completed 50 levels on their own joined pet. Bonuses add together, not compound; cells and other loot stay unchanged. This applies to public and private rooms.'
         : 'New difficulty rooms add 20% of configured coins, account XP and pet XP for each additional distinct player, plus 20% per completed 50 levels on each player’s own pet. These bonuses add together; other loot is unchanged. Older rooms and summoned past raids keep their saved reward rules.'}</li>}
       <li>Each manual tap and each visible-screen auto tap deals pet level damage, doubled for each of the pet's elements that matches a boosted element.</li>
      <li>Mythical Animal cards deal 50% additional damage (1.5×) after elemental boosts, for both manual and automatic strikes. Fractional damage totals are rounded down once per hourly strike. Past strikes keep their original damage.</li>
       <li>While this room is open and visible, it automatically records 4 taps per second. Hiding the tab or leaving the room pauses them. These screen-open taps count as manual taps, so if any are recorded during an hour, the random 10–100 offline taps do not stack on top.</li>
      <li>Up to 8 taps per second count in total, including automatic and manual taps. Extra taps will not count.</li>
      <li>Each pet has a 5% critical-hit chance, increased by 0.01 percentage point per trained Luck point. Critical hits deal 2× damage.</li>
      <li>Each hourly strike may injure your pet using the odds above{o ? '' : ' (set per boss, 5% total by default: 3% fatigued, 1.5% injured, 0.5% wounded)'}. An injured pet cannot strike until it recovers: spend a random 1 to 30 food (uniform) shown on the card, or wait 2 hours. Injuries follow the pet: they persist if you resign and rejoin or move the same pet into another room. You get an Inbox notice when your pet is injured.</li>
      <li>Rooms never expire. They end when the boss is defeated or every member resigns. Resigning needs confirmation and forfeits all rewards for that room.</li>
      <li>At defeat, every active member with more than 0 damage claims the full listed rewards exactly once, including the boss's exclusive variant, obtainable only from this raid. Claim these directly on the room page, not from the Inbox (the Inbox only sends a victory notice).</li>
      <li>Pet XP from raids is not capped at the pet's current manual level-up threshold. All awarded Pet XP is kept, including XP earned beyond that threshold. Claim pet level-ups manually in the Care Den.</li>
      <li>Completing a room raid also rolls the standard 5% completion card bonus.</li>
      <li>Each eligible contributor also receives one 5% treasure roll when the room is defeated.</li>
    </ol></section>;
}

export function RaidRoomsPage({ refresh, notify }: { refresh: () => void; notify: Notify }) {
  const params = new URLSearchParams(useSearch());
  const roomId = params.get('room'); const code = params.get('code'); const joinRoomId = params.get('join');
  const [, setLocation] = useLocation();
  const board = usePoll<RoomRaidBoard>(roomId ? null : roomRaidBoard);
  useLogoutClear(board.clear);
  const [tab, setTab] = useState<'catalog' | 'summon' | 'public' | 'mine'>('catalog');
  const [create, setCreate] = useState<RoomRaidTemplate | null>(null);
  const [summon, setSummon] = useState<RoomRaidTemplate | null>(null);
  const [join, setJoin] = useState<{ room?: string; code?: string } | null>(code ? { code } : joinRoomId ? { room: joinRoomId } : null);
  const { state: economy, loading: walletLoading } = useEconomy();
  useEffect(() => {
    if (code) setJoin({ code });
    else if (joinRoomId) setJoin({ room: joinRoomId });
  }, [code, joinRoomId]);
  const open = (id: string) => setLocation(`/raids?room=${id}`);

  if (roomId) return <RoomView key={roomId} roomId={roomId} refresh={refresh} notify={notify} back={() => setLocation('/raids')} />;
  const b = board.data;
  const heading = <div className="page-heading"><div><div className="eyebrow">Room raids · tap together</div><h1>Raid <span>rooms</span></h1><p className="subhead">Pick a boss, open a camp, bring friends. The weekly global raid still runs on its own.</p></div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Link href="/raid" className="btn ghost" data-testid="link-rr-weekly"><Swords size={15} />Weekly raid</Link><button className="btn secondary" onClick={() => setJoin({})} disabled={!b} data-testid="button-rr-join-open"><DoorOpen size={15} />Join</button><button className="btn secondary" onClick={() => void board.reload()} data-testid="button-rr-refresh" aria-label="Refresh"><RefreshCw size={15} /></button></div></div>;
  if (board.loading && !b) return <div className="page-wrap rr" data-testid="page-raid-rooms">{heading}<div className="loading-shimmer" style={{ height: 120 }} /><div className="rr-list"><div className="loading-shimmer" style={{ height: 90 }} /><div className="loading-shimmer" style={{ height: 90 }} /></div></div>;
  if (!b) return <div className="page-wrap rr" data-testid="page-raid-rooms">{heading}<div className="notice error" role="alert" data-testid="error-rr-board">Could not load raid rooms: {board.error} <button className="btn secondary" onClick={() => void board.reload()} data-testid="button-rr-retry">Retry</button></div></div>;
  const after = (id: string) => { setCreate(null); setSummon(null); setJoin(null); notify('You are in. Start tapping.', 'success'); refresh(); void board.reload(); open(id); };
  return <div className="page-wrap rr" data-testid="page-raid-rooms">{heading}
    {board.error && <div className="notice error" role="alert" style={{ marginBottom: 10 }} data-testid="error-rr-stale">Live updates paused: {board.error}. <button className="text-link eco-linkbtn" onClick={() => void board.reload()}>Retry</button></div>}
     <HumanMatchBonusNote testId="notice-room-raids-human-match-bonus" />
     <p className="rr-meta" style={{ marginBottom: 10 }} data-testid="text-rr-supplies">Food {b.food.toLocaleString()} · Pet pills {b.pet_pills.toLocaleString()} (use them in the Care Den)</p>
    <div className="rr-tabs" role="tablist">{([['catalog', `Bosses (${b.templates.length})`], ['summon', `Summon past raids (${b.summon_templates?.length ?? 0})`], ['public', `Public rooms (${b.public_rooms.length})`], ['mine', `My rooms (${b.mine.length})`]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`rr-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)} data-testid={`tab-rr-${k}`}>{l}</button>)}</div>
     {tab === 'catalog' && <section className="rr-section">{b.templates.length ? <div className="rr-list">{b.templates.map((t) => {
       const completed = b.mine.some(room => room.raid.id === t.id && room.status === 'defeated');
       return <div key={t.id} className="raid-card" data-testid={`card-rr-template-${t.id}`}>
         <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><RaidArt path={t.boss.image_path} label={t.boss.name} small enlarge /><div style={{ minWidth: 0 }}><h3>{t.name}</h3><div className="rr-meta">{t.boss.name} · five HP difficulty tiers · boost {t.boosted_elements.join(', ') || 'none'}</div></div></div>
        <div className="rr-meta" style={{ marginTop: 10 }}>Exclusive variant: <b style={{ color: 'var(--rr-ink)' }}>{t.variant.label}</b> for {t.variant.parent_name}</div>
       <Rewards r={t.rewards} /><div className="rr-meta" style={{ marginTop: 6 }}>Injury odds per hour: {t.injury_odds.fatigued}% / {t.injury_odds.injured}% / {t.injury_odds.wounded}%</div>
       <button className={`btn ${completed ? 'rr-completed' : ''}`} style={{ width: '100%', marginTop: 10 }}
         disabled={completed} onClick={() => { if (!completed) setCreate(t); }} data-testid={`button-rr-create-${t.id}`}>
         {completed ? 'Completed' : <><Plus size={15} />Open a room</>}
       </button></div>;
     })}</div>
      : <div className="empty-state" data-testid="empty-rr-templates"><div className="empty-mark"><Swords size={22} /></div><h3>No bosses on the board</h3><p>New room bosses appear when the team makes them available.</p></div>}</section>}
    {tab === 'summon' && <section className="rr-section">
      {b.summon_templates?.length ? <div className="rr-list">{b.summon_templates.map((t) => <div key={t.id} className="raid-card" data-testid={`card-rr-summon-template-${t.id}`}>
         <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><RaidArt path={t.variant.image_path} label={t.variant.label} enlarge /><div style={{ minWidth: 0 }}><div className="eyebrow">Past raid · exclusive variant</div><h3>{t.name}</h3><div className="rr-meta">Boss: {t.boss.name}</div><div className="rr-meta">Reward: <b>{t.variant.label}</b> · {t.variant.parent_name}</div></div></div>
        <div className="rr-meta" style={{ marginTop: 10 }}>1,000,000 HP · private invite code · host 10,000 coins · 2,000 coins per entry</div>
        <Rewards r={t.rewards} />
        <button className="btn" style={{ width: '100%', marginTop: 10 }} disabled={walletLoading || (economy?.balance ?? 0) < 10000} onClick={() => setSummon(t)} data-testid={`button-rr-summon-${t.id}`}>
          <Plus size={15} />{walletLoading ? 'Checking balance…' : (economy?.balance ?? 0) < 10000 ? 'Need 10,000 coins' : 'Summon this past raid · 10,000 coins'}
        </button>
      </div>)}</div>
      : <div className="empty-state" data-testid="empty-rr-summon"><div className="empty-mark"><Swords size={22} /></div><h3>No past raid variants to summon</h3><p>Completed raid templates appear here after they are archived, while their exclusive variant is still missing from your collection.</p></div>}
    </section>}
    {tab === 'public' && <section className="rr-section">{b.public_rooms.length ? <div className="rr-list">{b.public_rooms.map((r) => <RoomTile key={r.id} r={r} onOpen={() => (b.mine.some((m) => m.id === r.id) ? open(r.id) : setJoin({ room: r.id }))} />)}</div> : <div className="empty-state" data-testid="empty-rr-public"><h3>No public rooms open</h3><p>Open one from the boss board and others can join with its ID.</p></div>}</section>}
    {tab === 'mine' && <section className="rr-section">{b.mine.length ? <div className="rr-list">{b.mine.map((r) => <RoomTile key={r.id} r={r} mine onOpen={() => open(r.id)} />)}</div> : <div className="empty-state" data-testid="empty-rr-mine"><h3>You are not in any room</h3><p>Open a room or join a friend with their code.</p></div>}</section>}
    <Rules />
    {create && <CreateDialog template={create} board={b} close={() => setCreate(null)} done={after} />}
    {summon && <SummonDialog template={summon} board={b} close={() => setSummon(null)} done={after} />}
    {join && <JoinDialog initial={join} board={b} close={() => { setJoin(null); setLocation('/raids'); }} done={after} />}
  </div>;
}

function RoomView({ roomId, refresh, notify, back }: { roomId: string; refresh: () => void; notify: Notify; back: () => void }) {
  const fn = useCallback(() => roomRaidState(roomId), [roomId]);
  const st = usePoll<RoomRaidState>(fn);
  const now = useNow(st.offset);
  const q = useRaidTapQueue(roomId, () => void st.reload());
  useLogoutClear(() => { st.clear(); q.clear(); });
  const retrySeconds = q.rateLimited ? Math.max(0, Math.ceil((q.retryAt - Date.now()) / 1000)) : 0;
  const [pops, setPops] = useState<{ id: number; x: number; y: number }[]>([]);
  const popId = useRef(0);
  const keyboardTapActivation = useRef(false);
  const tapActionRef = useRef<() => void>(() => undefined);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const [reward, setReward] = useState<RoomRaidRewards | null>(null);
  const { notice: criticalNotice, show: showCritical } = useRaidCriticalCallout();
  const hasCriticalBaseline = useRef(false);
  const lastRoomCritical = useRef<string | null>(null);
  const req = useRequestIds();
  const visitTapBaseline = useRef<{ roomId: string; tapCount: number } | null>(null);
  const s = st.data;
  useRaidBossMusic('room', s?.room.raid.id);
  useGameVictory(`raid-room:${roomId}`,
    s?.room.status === 'defeated' && s.me?.status === 'active' && !!s.me.eligible,
    s?.room.status === 'active' && s.me?.status === 'active');
  const autoTapActive = Boolean(s && s.room.status === 'active' && s.me?.status === 'active'
    && !(s.me.injury && new Date(s.me.injury.recover_at).getTime() > now));
  useEffect(() => {
    if (!autoTapActive) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') tapActionRef.current();
    }, 250);
    return () => window.clearInterval(timer);
  }, [autoTapActive, roomId]);
  useEffect(() => {
    if (!s) return;
    const event = s.me?.latest_critical;
    const id = event?.id ?? null;
    if (!hasCriticalBaseline.current) {
      hasCriticalBaseline.current = true;
      lastRoomCritical.current = id;
      return;
    }
    if (event && id !== lastRoomCritical.current) {
      lastRoomCritical.current = id;
      if (event.critical_hits > 0 && event.damage > 0) showCritical(event.damage);
    }
  }, [s?.me?.latest_critical?.id, s?.me?.latest_critical?.damage, s?.me?.latest_critical?.critical_hits, showCritical]);

  const act = async (a: 'resign' | 'recover' | 'claim', extra: Record<string, unknown> = {}) => {
    const payload = { room_id: roomId, ...extra };
    setBusy(a); setErr('');
    try {
      const r = await roomRaidAction(a, payload, req.get(a + JSON.stringify(payload))); req.done();
      if (a === 'claim' && r.reward) setReward(r.reward);
      notify(a === 'resign' ? 'You resigned from this room.' : a === 'recover' ? 'Your pet is back on its feet.' : r.already_applied ? 'Rewards were already claimed.' : 'Rewards claimed.', 'success');
      setConfirm(false); await st.reload(); refresh();
    } catch (e) { setErr(`${errText(e)} Retrying reuses the same request.`); } finally { setBusy(''); }
  };

  if (st.loading && !s) return <div className="page-wrap rr" data-testid="page-raid-room"><div className="loading-shimmer" style={{ height: 340 }} /></div>;
  if (!s) return <div className="page-wrap rr" data-testid="page-raid-room"><button className="btn ghost" onClick={back} data-testid="button-rr-back"><ArrowLeft size={15} />All rooms</button><div className="notice error" role="alert" style={{ marginTop: 10 }} data-testid="error-rr-room">Could not load this room: {st.error} <button className="btn secondary" onClick={() => void st.reload()} data-testid="button-rr-room-retry">Retry</button></div></div>;
   const { room, me, members } = s; const t = room.raid;
   if (me && room.id === roomId && visitTapBaseline.current?.roomId !== roomId) {
     visitTapBaseline.current = { roomId, tapCount: me.manual_taps + me.pending_taps };
   }
  const left = Math.max(0, room.max_hp - room.total_damage - q.inflight * 0);
  const injured = me?.injury && new Date(me.injury.recover_at).getTime() > now ? me.injury : null;
  const canTap = room.status === 'active' && me?.status === 'active' && !injured;
  const dmg = me ? perTap(me.pet, t.boosted_elements) : 0;
  const dmgFormula = me ? tapFormula(me.pet, t.boosted_elements) : '';
   const localTapCount = q.accepted + q.pending + q.inflight;
   const serverTapCount = (me?.manual_taps ?? 0) + (me?.pending_taps ?? 0);
   const serverTapDeltaThisVisit = Math.max(0, serverTapCount - (visitTapBaseline.current?.roomId === roomId
     ? visitTapBaseline.current.tapCount
     : serverTapCount));
   const unreflectedLocalTaps = Math.max(0, localTapCount - serverTapDeltaThisVisit);
   const estimatedPendingTaps = (me?.pending_taps ?? 0) + unreflectedLocalTaps;
   const calculatedTotalDamage = (me?.damage ?? 0) + estimatedPendingTaps * dmg;
   const autoDamagePerSecond = dmg * 4;
   const autoDamagePerMinute = autoDamagePerSecond * 60;
  const nextTick = room.next_tick_at ? new Date(room.next_tick_at).getTime() : null;
   const tap = (button?: HTMLButtonElement, clientX?: number, clientY?: number) => {
     if (!canTap) return;
     q.add(1);
      if (!button || clientX === undefined || clientY === undefined) return;
      const r = button.getBoundingClientRect(); const id = ++popId.current;
     setPops((p) => [...p.slice(-12), { id, x: clientX - r.left, y: clientY - r.top }]);
    window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 700);
  };
   tapActionRef.current = () => tap();
  const copyInviteCode = async () => {
    if (!room.code) return;
    try {
      await navigator.clipboard.writeText(room.code);
      notify('Invite code copied.', 'success');
    } catch {
      notify('Copy is unavailable here; share the displayed invite code.', 'error');
    }
  };
  const sorted = [...members].sort((a, b) => b.damage - a.damage);
   const assaultPets = sorted.slice(0, 10).map((member, index) => ({
     id: member.user_id,
     name: member.pet.name,
     imagePath: member.pet.image_path,
     rank: index + 1,
   }));
  const unsynced = q.pending + q.inflight;

   return <div className="page-wrap rr" data-testid="page-raid-room">
     <div className="rr-room-actions" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
       <button className="btn ghost" onClick={back} data-testid="button-rr-back"><ArrowLeft size={15} />All rooms</button>
       <button className="btn secondary" onClick={() => void st.reload()} data-testid="button-rr-room-refresh"><RefreshCw size={15} />Refresh</button>
       {room.status === 'active' && me?.status === 'active' && <RoomFriendInviteButton roomType="raid" roomId={room.id} />}
     </div>
    {st.error && <div className="notice error" role="alert" style={{ marginBottom: 10 }} data-testid="error-rr-room-stale">Live updates paused: {st.error}. <button className="text-link eco-linkbtn" onClick={() => void st.reload()}>Retry</button></div>}
     <RaidCriticalCallout notice={criticalNotice} testId="text-rr-critical" />
    <section className="rr-stage" data-testid="section-rr-stage">
      {t.background_path && <div className="rr-stage-bg" aria-hidden="true"><RaidArt path={t.background_path} label="" /></div>}
        <div className="rr-stage-top"><RaidAssaultScene
          bossName={t.boss.name}
          bossImagePath={t.boss.image_path}
          bossTestId="img-rr-boss"
          pets={assaultPets}
          animate={room.status === 'active'}
          testId="visual-rr-assault"
        />
       <div style={{ minWidth: 0 }}><div className="eyebrow">{room.status === 'active' ? 'Live room' : room.status === 'defeated' ? 'Boss defeated' : 'Abandoned'} · {room.summoned ? 'summoned private raid' : room.visibility}</div>
            {room.code && <div className="rr-meta" style={{ color: '#e9cfae', marginTop: 4 }}>Invite code <code data-testid="text-rr-invite-code">{room.code}</code> <button type="button" className="text-link eco-linkbtn" onClick={() => void copyInviteCode()} data-testid="button-rr-copy-code">Copy</button></div>}
           {room.summoned && <div className="rr-meta" style={{ color: '#e9cfae', marginTop: 4 }}>Private · fixed 1,000,000 HP · 2,000 coins per entry</div>}
           <h2 data-testid="text-rr-title">{room.title}</h2><div className="rr-meta" style={{ color: '#e9cfae' }}>{t.boss.name} · boost {t.boosted_elements.join(', ') || 'none'} · {room.participant_count} raiders{t.difficulty ? ` · ${t.difficulty} · ${room.total_pet_levels ?? 0} joined pet levels` : ''}</div>
          <div className="rr-meta" style={{ color: '#e9cfae', marginTop: 4 }}>Room ID <code data-testid="text-rr-id">{room.id}</code></div></div></div>
      <div className="rr-hp" style={{ marginTop: 14 }} role="progressbar" aria-valuemin={0} aria-valuemax={room.max_hp} aria-valuenow={left} aria-label="Boss HP"><i style={{ transform: `scaleX(${room.max_hp ? left / room.max_hp : 0})` }} /></div>
      <div className="raid-figures"><div className="raid-fig"><small>HP left</small><b data-testid="text-rr-hp">{left.toLocaleString()}</b></div><div className="raid-fig"><small>Max HP</small><b>{room.max_hp.toLocaleString()}</b></div><div className="raid-fig"><small>Next strike</small><b data-testid="text-rr-countdown">{room.status === 'active' && nextTick ? fmtLeft(nextTick - now) : '--'}</b></div></div>

      {room.status === 'active' && me?.status === 'active' && <>
         <div className="rr-tap-preview" role="group" aria-label={`Calculated damage per tap: ${dmg.toLocaleString()}; combined auto and manual total damage including pending taps: ${calculatedTotalDamage.toLocaleString()}`} data-testid="text-rr-damage-preview">
          <span>Calculated damage per tap</span><strong>+{dmg.toLocaleString()}</strong><small>{dmgFormula}</small>
          <small className="rr-auto-rate">{canTap
            ? `Visible-screen auto-strikes: 4 taps/s × ${dmg.toLocaleString()} damage = ${autoDamagePerSecond.toLocaleString()} damage/s (${autoDamagePerMinute.toLocaleString()}/min).`
            : `${me.pet.name} is recovering; screen-open strikes resume when the pet is ready.`}</small>
           <small className="rr-total-damage" data-testid="text-rr-total-damage">
             Combined auto + manual damage: +{calculatedTotalDamage.toLocaleString()} estimated total · {estimatedPendingTaps.toLocaleString()} taps pending hourly settlement.
           </small>
        </div>
         <button type="button" className="rr-tap" disabled={!canTap} onClick={(event) => {
           if (event.detail === 0 && keyboardTapActivation.current) {
             keyboardTapActivation.current = false;
             return;
           }
           tap(event.currentTarget, event.clientX, event.clientY);
         }}
           onKeyDown={(event) => {
             if (event.key !== ' ' && event.key !== 'Enter') return;
             event.preventDefault();
             keyboardTapActivation.current = true;
             const bounds = event.currentTarget.getBoundingClientRect();
             tap(event.currentTarget, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
           }}
           onKeyUp={(event) => {
             if (event.key !== ' ' && event.key !== 'Enter') return;
             event.preventDefault();
             window.setTimeout(() => { keyboardTapActivation.current = false; }, 0);
           }}
           aria-keyshortcuts="Space Enter"
          aria-label={`Add one manual strike against ${t.boss.name}. ${dmg} damage per tap. Automatic strikes add 4 taps per second while this room is visible.`} data-testid="button-rr-tap">
           <span>{injured ? 'Recovering' : 'Add a manual strike'}<small>{injured ? `${me.pet.name} is ${injured.kind}` : `${me.pet.name} · ${dmg} damage per tap · 4 automatic taps/sec while visible · Space/Enter repeats`}</small></span>
          {pops.map((p) => <span key={p.id} className="rr-pop" style={{ left: p.x, top: p.y }} aria-hidden="true">+{dmg}</span>)}
        </button>
        <div className={`rr-sync ${q.error ? 'err' : unsynced ? '' : 'ok'}`} role="status" aria-live="polite" data-testid="status-rr-sync">
          <span>{unsynced ? `${unsynced} tap${unsynced === 1 ? '' : 's'} waiting to count` : 'All taps counted'}</span><span>Taps waiting to count: {me.pending_taps}</span><span>Counted this visit: {q.accepted}</span>
          {q.error && <><span>{q.error}</span><button className="btn secondary" onClick={q.retry} disabled={retrySeconds > 0} data-testid="button-rr-sync-retry">{retrySeconds > 0 ? `Retry in ${retrySeconds}s` : 'Retry now'}</button></>}
          {q.rate && !q.error && <span data-testid="text-rr-rate">{q.rate}</span>}
        </div>
        {injured && <div className="rr-sync err" style={{ marginTop: 10 }} data-testid="section-rr-injury"><span>{me.pet.name} is {injured.kind}. Recover with {injured.food} food (you have {s.food}) or wait {fmtLeft(new Date(injured.recover_at).getTime() - now)}.</span><button className="btn" disabled={!!busy || s.food < injured.food} onClick={() => void act('recover')} data-testid="button-rr-recover"><Heart size={15} />{busy === 'recover' ? 'Feeding...' : `Feed ${injured.food} food`}</button></div>}
      </>}
      {room.status === 'defeated' && me && <div className="rr-sync ok" style={{ marginTop: 10 }} data-testid="section-rr-victory"><Trophy size={16} />
        {me.status === 'resigned' ? <span>You resigned, so no rewards for this room.</span> : !me.eligible ? <span>You dealt no damage, so no rewards.</span> : me.claimed ? <span>Rewards claimed.</span> : <><span>Victory. Claim your rewards:</span><button className="btn" disabled={!!busy} onClick={() => void act('claim')} data-testid="button-rr-claim">{busy === 'claim' ? 'Claiming...' : 'Claim rewards'}</button></>}
      </div>}
      {reward && <Rewards r={reward} testId="text-rr-claimed" />}
       {room.status === 'defeated' && me && me.status === 'active' && me.eligible && <>
         <CompletionBonus source="raid" id={room.id} />
         <MinigameTreasureBonus game="room_raid" id={room.id} />
       </>}
      <div style={{ marginTop: 12 }}><div className="eyebrow">{me?.reward_preview ? `Your reward estimate · +${me.reward_preview.raid_reward_bonus_percent ?? 0}% raid bonus` : 'Configured rewards for each active contributor'}</div><Rewards r={me?.reward_preview ?? t.rewards} /><div className="rr-meta" style={{ color: '#e9cfae', marginTop: 4 }}>Variant: {t.variant.label} for {t.variant.parent_name}</div></div>
    </section>
    {err && <div className="notice error" role="alert" style={{ marginBottom: 10 }} data-testid="error-rr-action">{err}</div>}

    <section className="raid-card rr-section" data-testid="list-rr-members"><h3><Users size={16} /> Members and contribution</h3>
      {sorted.map((m, i) => <div key={m.user_id} className={`raid-row ${me?.user_id === m.user_id ? 'me' : ''}`} data-testid={`row-rr-member-${m.user_id}`}>
        <span className="raid-rank">{i + 1}</span><RaidArt path={m.pet.image_path} label={m.pet.name} small />
        <div style={{ minWidth: 0 }}><div className="t">{m.username}{me?.user_id === m.user_id ? ' (you)' : ''}{m.status === 'resigned' ? ' · resigned' : ''}</div>
          <div className="s">{m.pet.name} · Lv {m.pet.level}{m.reward_level_snapshot === undefined ? '' : ` · reward level ${m.reward_level_snapshot}`} · {m.manual_taps.toLocaleString()} manual / {m.auto_taps.toLocaleString()} offline taps{m.pending_taps ? ` · ${m.pending_taps} pending` : ''}</div>
          <div className="s">{m.injury ? <><Clock3 size={11} /> {m.injury.kind} until {new Date(m.injury.recover_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</> : 'Ready'}{room.status === 'defeated' ? m.claimed ? ' · claimed' : m.eligible ? ' · eligible' : ' · no reward' : ''}</div></div>
        {m.reward_preview && <div className="s" data-testid={`text-rr-member-reward-${m.user_id}`}>+{m.reward_preview.raid_reward_bonus_percent ?? 0}% · {m.reward_preview.coins.toLocaleString()} coins · {m.reward_preview.account_xp.toLocaleString()} account XP · {m.reward_preview.pet_xp.toLocaleString()} pet XP</div>}
        <div className="raid-dmg">{m.damage.toLocaleString()}<small>damage</small></div></div>)}
    </section>
    {room.status === 'active' && me?.status === 'active' && <button className="btn ghost" style={{ marginBottom: 16 }} onClick={() => setConfirm(true)} data-testid="button-rr-resign"><Flag size={15} />Resign from room</button>}
     <Rules t={t} summoned={room.summoned} />
    {confirm && <Modal title="Resign from this room?" onClose={() => setConfirm(false)} testId="dialog-rr-resign"><p className="row-sub">You forfeit every reward for this room, your pet is freed, and rejoining will not restore reward eligibility for past damage. Unsynced taps ({unsynced}) will be lost.</p>
      <div className="rr-actions"><button className="btn ghost" onClick={() => setConfirm(false)} data-testid="button-rr-resign-cancel">Keep fighting</button><button className="btn" disabled={!!busy} onClick={() => void act('resign')} data-testid="button-rr-resign-confirm">{busy === 'resign' ? 'Resigning...' : 'Resign'}</button></div></Modal>}
  </div>;
}
