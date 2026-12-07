import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Copy, Gift, Layers, Minus, PencilLine, RefreshCw, Search, ShieldCheck, Users, X } from 'lucide-react';
import { adminCatalog, adminPlayers, adminPlayerDetail, adminPlayerAdjust, adminPlayerGiftOptions, adminPlayerSupporterGrant, type AdminCatalogEntry, type AdminKind, type AdminPlayer, type AdminPlayerDetail, type AdminAdjustment, type AdminAdjustmentPayload, type AdminGiftOptions } from '@/lib/admin-db';
import { PlayerAvatar as SharedPlayerAvatar } from '@/components/player-avatar';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import './admin-player-support.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Action = 'grant_resources' | 'remove_resources' | 'grant_card' | 'grant_cosmetic' | 'grant_coin_shields' | 'grant_avatar_cosmetic' | 'grant_username_effect' | 'grant_supporter_status' | 'rename';
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const fmt = (n: number | null | undefined) => Number(n ?? 0).toLocaleString();
const PAGE = 25;

export function AdminPlayerSupport({ notify, onChanged, currentUserId }: { notify: Notify; onChanged: () => void; currentUserId: string | null }) {
  const [query, setQuery] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(1);
  const [players, setPlayers] = useState<AdminPlayer[]>([]); const [total, setTotal] = useState(0); const [pageSize, setPageSize] = useState(PAGE);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const req = useRef(0);
  const load = useCallback(async () => {
    const my = ++req.current; setLoading(true); setError('');
    try { const r = await adminPlayers(search, page); if (my !== req.current) return; setPlayers(r.players ?? []); setTotal(r.total ?? 0); setPageSize(r.page_size || PAGE); }
    catch (e) { if (my === req.current) setError(errText(e)); }
    finally { if (my === req.current) setLoading(false); }
  }, [search, page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [query]);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const patchPlayer = (p: AdminPlayer) => setPlayers((list) => list.map((x) => (x.id === p.id ? p : x)));

  return <div className="ps-layout">
    <section className="panel" style={{ padding: 14 }}>
      <label className="field" style={{ margin: '0 0 10px' }}><span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Search size={13} />Find a player</span>
        <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Username or player ID" data-testid="admin-player-search" /></label>
      <div className="row-sub" style={{ margin: '0 4px 8px' }} data-testid="text-player-total">{fmt(total)} players</div>
      {error ? <div className="notice error" role="alert" data-testid="error-player-directory"><strong>Could not load players</strong><br />{error}<div style={{ marginTop: 8 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-player-directory-retry"><RefreshCw size={15} />Retry</button></div></div>
        : loading ? <div className="grid" style={{ gap: 8 }}>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="loading-shimmer" style={{ height: 54 }} />)}</div>
        : !players.length ? <div className="empty-state" style={{ padding: '34px 14px' }}><div className="empty-mark"><Users size={22} /></div><h3>No explorers found</h3><p>Check the spelling, or paste a full player ID.</p></div>
        : <div>{players.map((p) => <div key={p.id} data-testid={`player-row-${p.id}`}>
          <div className={`ps-row ${selected === p.id ? 'on' : ''}`} onClick={() => setSelected(p.id)}>
            <PlayerAvatar p={p} size={38} />
            <button type="button" className="ps-row-select" onClick={() => setSelected(p.id)} aria-pressed={selected === p.id} data-testid={`button-select-player-${p.id}`}>
              <span className="row-main"><span className="row-title ps-ellipsis" style={{ display: 'block' }}>{p.username}{p.id === currentUserId && <span className="pill" style={{ marginLeft: 6, padding: '2px 6px' }}>you</span>}</span>
                <span className="row-sub ps-ellipsis" style={{ display: 'block' }}>Lv {p.level} · {fmt(p.coins)} coins · {fmt(p.collection_size)} cards</span></span>
            </button>
          </div></div>)}</div>}
      {pages > 1 && <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 10 }}>
        <button className="icon-btn" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)} aria-label="Previous page" data-testid="button-player-prev"><ArrowLeft size={15} /></button>
        <span className="row-sub" data-testid="text-player-page">Page {page} of {pages}</span>
        <button className="icon-btn" disabled={page >= pages || loading} onClick={() => setPage(page + 1)} aria-label="Next page" data-testid="button-player-next"><ArrowRight size={15} /></button>
      </div>}
    </section>
    {selected ? <PlayerDetail key={selected} id={selected} notify={notify} isSelf={selected === currentUserId}
      onMutated={(p) => { patchPlayer(p); if (p.id === currentUserId) onChanged(); }} />
      : <section className="empty-state"><div className="empty-mark"><ShieldCheck size={22} /></div><h3>Pick a player</h3><p>Select someone from the directory to review balances, collection and support history.</p></section>}
  </div>;
}

function PlayerAvatar({ p, size }: { p: AdminPlayer; size: number }) {
  return <SharedPlayerAvatar name={p.username} imageUrl={p.avatar_url} size={size} />;
}

function PlayerDetail({ id, notify, isSelf, onMutated }: { id: string; notify: Notify; isSelf: boolean; onMutated: (p: AdminPlayer) => void }) {
  const [detail, setDetail] = useState<AdminPlayerDetail | null>(null);
  const [giftOptions, setGiftOptions] = useState<AdminGiftOptions | null>(null);
  const [giftOptionsError, setGiftOptionsError] = useState('');
  const [cq, setCq] = useState(''); const [cs, setCs] = useState(''); const [cp, setCp] = useState(1);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [dialog, setDialog] = useState<Action | null>(null);
  const req = useRef(0);
  const giftReq = useRef(0);
  const load = useCallback(async () => {
    const my = ++req.current; setLoading(true); setError('');
    try { const d = await adminPlayerDetail(id, cs, cp); if (my === req.current) setDetail(d); }
    catch (e) { if (my === req.current) setError(errText(e)); }
    finally { if (my === req.current) setLoading(false); }
  }, [id, cs, cp]);
  useEffect(() => { void load(); }, [load]);
  const loadGiftOptions = useCallback(async () => {
    const my = ++giftReq.current;
    setGiftOptionsError('');
    try {
      const options = await adminPlayerGiftOptions(id);
      if (my === giftReq.current) setGiftOptions(options);
    } catch (e) {
      if (my === giftReq.current) setGiftOptionsError(errText(e));
    }
  }, [id]);
  useEffect(() => { void loadGiftOptions(); }, [loadGiftOptions]);
  useEffect(() => { const t = window.setTimeout(() => { setCs(cq.trim()); setCp(1); }, 300); return () => clearTimeout(t); }, [cq]);
  const copyId = async () => { try { await navigator.clipboard.writeText(id); notify('Player ID copied.', 'success'); } catch { notify('Could not copy. Select the ID manually.', 'error'); } };

  if (error && !detail) return <section className="notice error" role="alert" data-testid="error-player-detail"><strong>Could not load this player</strong><br />{error}<div style={{ marginTop: 8 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-player-detail-retry"><RefreshCw size={15} />Retry</button></div></section>;
  if (!detail) return <section className="panel"><div className="loading-shimmer" style={{ height: 70 }} /><div className="loading-shimmer" style={{ height: 90, marginTop: 12 }} /><div className="loading-shimmer" style={{ height: 200, marginTop: 12 }} /></section>;
  const p = detail.player;
  const cardPages = Math.max(1, Math.ceil((detail.cards_total || 0) / (detail.page_size || 1)));
  const done = (player: AdminPlayer, msg: string) => { onMutated(player); notify(msg, 'success'); setDialog(null); void load(); void loadGiftOptions(); };
  const tempEffectName = giftOptions?.username_effects.find((effect) => effect.key === giftOptions.temporary_username_effect)?.name;
  const permanentEffectName = giftOptions?.username_effects.find((effect) => effect.key === giftOptions.username_effect)?.name;

  return <section className="panel" data-testid="panel-player-detail">
    <div className="ps-identity">
      <PlayerAvatar p={p} size={58} />
      <div style={{ minWidth: 0 }}>
        <div className="eyebrow">Player support{isSelf ? ' · your account' : ''}</div>
        <h2 data-testid="text-player-username">{p.username}</h2>
        <button className="btn ghost" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => void copyId()} data-testid="button-copy-player-id"><Copy size={13} /><span className="ps-mono ps-ellipsis" style={{ maxWidth: 220 }} data-testid="text-player-id">{p.id}</span></button>
      </div>
    </div>
    <div className="ps-balances">
      <div className="ps-bal"><span className="stat-label">Level</span><b data-testid="text-player-level">{p.level}</b><span className="row-sub">{fmt(p.total_xp)} XP</span></div>
      <div className="ps-bal"><span className="stat-label">Coins</span><b data-testid="text-player-coins">{fmt(p.coins)}</b></div>
      <div className="ps-bal"><span className="stat-label">Food</span><b data-testid="text-player-food">{fmt(p.food)}</b></div>
      <div className="ps-bal"><span className="stat-label">Fusion cells</span><b data-testid="text-player-cells">{fmt(p.fusion_cells)}</b></div>
    </div>
    <div className="row-sub" style={{ marginBottom: 12 }}>{fmt(p.collection_size)} unique cards · {fmt(p.copies)} copies · joined {new Date(p.created_at).toLocaleDateString()}</div>
    <div className="ps-gift-summary" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(155px,1fr))', gap: 8, margin: '10px 0 14px', padding: 10, border: '1px solid var(--line)', borderRadius: 12, background: 'var(--surface-2, #f7f4e8)' }} data-testid="player-gift-inventory">
      {giftOptions ? <>
        <div style={{ display: 'grid', gap: 3 }}><span className="row-sub">Coin Shields</span><b>{fmt(giftOptions.coin_shields)}</b></div>
        <div style={{ display: 'grid', gap: 3 }}><span className="row-sub">Avatar styles</span><b>{giftOptions.owned_avatar_cosmetics.length} unlocked</b></div>
        <div style={{ display: 'grid', gap: 3 }}><span className="row-sub">Permanent username effect</span><b>{permanentEffectName || giftOptions.username_effect || 'None'}</b></div>
        <div style={{ display: 'grid', gap: 3 }}><span className="row-sub">Temporary username effect</span><b>{tempEffectName || giftOptions.temporary_username_effect
          ? `${tempEffectName || giftOptions.temporary_username_effect} · ${giftOptions.temporary_username_effect_until ? new Date(giftOptions.temporary_username_effect_until).toLocaleDateString() : 'active'}`
          : 'None'}</b></div>
        <div style={{ display: 'grid', gap: 3 }}><span className="row-sub">30-day Supporter access</span><b>{giftOptions.supporter_until ? new Date(giftOptions.supporter_until).toLocaleDateString() : 'Inactive'}</b></div>
      </> : giftOptionsError
        ? <span className="row-sub" role="alert">Gift inventory unavailable: {giftOptionsError}</span>
        : <span className="row-sub">Loading gift inventory…</span>}
    </div>
    <div className="ps-actions">
      <button className="btn" onClick={() => setDialog('grant_resources')} data-testid="button-open-grant-resources"><Gift size={15} />Grant resources</button>
      <button className="btn danger" onClick={() => setDialog('remove_resources')} data-testid="button-open-remove-resources"><Minus size={15} />Remove resources</button>
      <button className="btn secondary" onClick={() => setDialog('grant_card')} data-testid="button-open-grant-card"><Layers size={15} />Grant card</button>
      <button className="btn secondary" onClick={() => setDialog('grant_cosmetic')} data-testid="button-open-grant-cosmetic"><Gift size={15} />Gift card style</button>
      <button className="btn secondary" disabled={!giftOptions} onClick={() => setDialog('grant_coin_shields')} data-testid="button-open-grant-shields"><Gift size={15} />Gift shields</button>
      <button className="btn secondary" disabled={!giftOptions} onClick={() => setDialog('grant_avatar_cosmetic')} data-testid="button-open-grant-avatar-cosmetic"><Gift size={15} />Gift avatar style</button>
      <button className="btn secondary" disabled={!giftOptions} onClick={() => setDialog('grant_username_effect')} data-testid="button-open-grant-username-effect"><Gift size={15} />Gift username effect</button>
      <button className="btn secondary" disabled={!giftOptions} onClick={() => setDialog('grant_supporter_status')} data-testid="button-open-grant-supporter"><Gift size={15} />Grant 30-day Supporter access</button>
      <button className="btn ghost" onClick={() => setDialog('rename')} data-testid="button-open-rename"><PencilLine size={15} />Moderate username</button>
    </div>
    {giftOptionsError && <div className="notice error" role="alert" data-testid="error-gift-inventory"><strong>Account gifts are unavailable.</strong> {giftOptionsError} <button className="auth-switch" onClick={() => void loadGiftOptions()}>Retry</button></div>}
    {error && <div className="notice error" role="alert">{error} <button className="auth-switch" onClick={() => void load()}>Retry</button></div>}

    <div className="section-head" style={{ marginTop: 6 }}><h2>Collection</h2><span className="pill">{fmt(detail.cards_total)} cards</span></div>
    <input className="input" value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Search this player's cards" style={{ marginBottom: 8 }} data-testid="input-player-card-search" />
    <div className="ps-cards" style={{ opacity: loading ? .55 : 1 }} data-testid="list-player-cards">
      {!detail.cards.length ? <p className="row-sub" style={{ padding: 10 }}>No cards match.</p> : detail.cards.map((c) => <div key={c.id} className="ps-card" data-testid={`row-player-card-${c.id}`}>
        <span className="row-main"><span className="row-title ps-ellipsis" style={{ display: 'block' }}>{c.shared_name || c.name}</span><span className="row-sub">{c.category} · {[c.element, c.secondary_element].filter(Boolean).join('/')} · power {c.power}{c.rarity ? ` · ${c.rarity}` : ''}</span></span>
        <span className="ps-copies" data-testid={`text-card-copies-${c.id}`}>x{c.copies}</span>
      </div>)}
    </div>
    {cardPages > 1 && <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 10 }}>
      <button className="icon-btn" disabled={cp <= 1 || loading} onClick={() => setCp(cp - 1)} aria-label="Previous cards" data-testid="button-cards-prev"><ArrowLeft size={15} /></button>
      <span className="row-sub">Page {cp} of {cardPages}</span>
      <button className="icon-btn" disabled={cp >= cardPages || loading} onClick={() => setCp(cp + 1)} aria-label="Next cards" data-testid="button-cards-next"><ArrowRight size={15} /></button>
    </div>}

    <div className="section-head"><h2>Personal cosmetics</h2></div>
    <div className="ps-cards" data-testid="list-player-cosmetics">
      {!detail.cosmetics.length ? <p className="row-sub" style={{ padding: 10 }}>No cosmetic copies owned.</p> : detail.cosmetics.map((c) => <div key={c.key} className="ps-card" data-testid={`row-player-cosmetic-${c.key}`}>
        <span className="row-main"><span className="row-title">{c.symbol} {c.name}</span><span className="row-sub" style={{ display: 'block' }}>{c.kind.replace('_', ' ')} · {fmt(c.equipped)} equipped · {fmt(Number(c.copies) - Number(c.equipped))} available</span></span>
        <span className="ps-copies">x{fmt(c.copies)}</span>
      </div>)}
    </div>
    <div className="section-head"><h2>Support history</h2></div>
    <div className="ps-audit" data-testid="player-audit">
      {!detail.audit.length ? <p className="row-sub">No support actions recorded for this player.</p> : detail.audit.map((a) => <AuditItem key={a.id} a={a} />)}
    </div>

    {dialog && <AdjustDialog action={dialog} detail={detail} giftOptions={giftOptions} close={() => setDialog(null)} done={done} />}
  </section>;
}

const ACTION_LABEL: Record<Action, string> = {
  grant_resources: 'Resource grant', remove_resources: 'Resource removal', grant_card: 'Card grant', grant_cosmetic: 'Card style gift',
  grant_coin_shields: 'Coin Shield gift', grant_avatar_cosmetic: 'Avatar style gift',
  grant_username_effect: 'Username effect gift', grant_supporter_status: '30-day Supporter access', rename: 'Username change',
};
function AuditItem({ a }: { a: AdminAdjustment }) {
  return <div className="ps-audit-item" data-testid={`audit-${a.id}`}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><strong>{ACTION_LABEL[a.action as Action] ?? a.action}</strong><span className="ps-mono">{new Date(a.created_at).toLocaleString()}</span></div>
    <div className="row-sub">by {a.actor_username || a.actor_id.slice(0, 8)}</div>
    <div style={{ marginTop: 6, color: '#3d5245' }}>&ldquo;{a.reason}&rdquo;</div>
    <div className="ps-diff"><div><div className="stat-label">Before</div><pre>{JSON.stringify(a.before ?? {}, null, 1)}</pre></div><div><div className="stat-label">After</div><pre>{JSON.stringify(a.after ?? {}, null, 1)}</pre></div></div>
  </div>;
}

/* ---------- dialog ---------- */
function Modal({ title, eyebrow, close, children }: { title: string; eyebrow: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close); closeRef.current = close;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const releaseScrollLock = lockPageScroll();
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not([data-close])')?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && ref.current) {
        const f = Array.from(ref.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select,textarea'));
        if (!f.length) return; const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', k);
    return () => {
      window.removeEventListener('keydown', k);
      prev?.focus?.({ preventScroll: true });
      releaseScrollLock();
    };
  }, []);
  return createPortal(<div className="ps-overlay" onClick={() => closeRef.current()}>
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="ps-dialog-title" className="panel ps-dialog" onClick={(e) => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}><div><div className="eyebrow">{eyebrow}</div><h2 id="ps-dialog-title" style={{ margin: '6px 0 14px' }}>{title}</h2></div>
        <button type="button" className="btn secondary" data-close onClick={() => closeRef.current()} aria-label="Back to player support" data-testid="button-support-close"><ArrowLeft size={15} />Back</button></div>
      {children}
    </div>
  </div>, document.body);
}

const intIn = (v: string, max: number) => { if (v.trim() === '') return 0; const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : NaN; };
const USERNAME = /^[A-Za-z0-9 _-]{3,24}$/;
type Pending = { payload: AdminAdjustmentPayload; summary: [string, string][] };

function AdjustDialog({ action, detail, giftOptions, close, done }: { action: Action; detail: AdminPlayerDetail; giftOptions: AdminGiftOptions | null; close: () => void; done: (p: AdminPlayer, msg: string) => void }) {
  const p = detail.player;
  const [coins, setCoins] = useState(''); const [food, setFood] = useState(''); const [cells, setCells] = useState('');
  const [shields, setShields] = useState('1');
  const [username, setUsername] = useState(p.username);
  const [source, setSource] = useState<'owned' | 'catalog'>('owned');
  const [cardId, setCardId] = useState(''); const [kind, setKind] = useState<AdminKind>('animal');
  const [catQ, setCatQ] = useState(''); const [catalog, setCatalog] = useState<AdminCatalogEntry[]>([]); const [catLoading, setCatLoading] = useState(false); const [catErr, setCatErr] = useState('');
  const [entry, setEntry] = useState<AdminCatalogEntry | null>(null);
  const [copies, setCopies] = useState('1');
  const [cosmeticKey, setCosmeticKey] = useState('');
  const [avatarType, setAvatarType] = useState<'border' | 'hat'>('border');
  const [avatarKey, setAvatarKey] = useState('');
  const [effectKey, setEffectKey] = useState('');
  const [effectDuration, setEffectDuration] = useState<'permanent' | '30_days'>('permanent');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [failed, setFailed] = useState(''); const [busy, setBusy] = useState(false); const [formErr, setFormErr] = useState('');
  const busyRef = useRef(false);
  const catReq = useRef(0);

  useEffect(() => {
    if (action !== 'grant_card' || source !== 'catalog') return;
    const t = window.setTimeout(async () => {
      const my = ++catReq.current; setCatLoading(true); setCatErr('');
      try { const r = await adminCatalog(kind, catQ.trim(), 1); if (my === catReq.current) setCatalog(r?.entries ?? []); }
      catch (e) { if (my === catReq.current) setCatErr(errText(e)); }
      finally { if (my === catReq.current) setCatLoading(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [action, source, kind, catQ]);

  const owned = detail.cards.find((c) => c.id === cardId);
  const target = `${p.username} (${p.id.slice(0, 8)}...)`;
  const r = reason.trim();

  const prepare = () => {
    setFormErr('');
    if (r.length < 3 || r.length > 240) return setFormErr('Support reason must be 3 to 240 characters.');
    const base = { target_id: p.id, request_id: crypto.randomUUID(), reason: r };
    if (action === 'grant_resources' || action === 'remove_resources') {
      const c = intIn(coins, 1000000), f = intIn(food, 100000), fc = intIn(cells, 100000);
      const removing = action === 'remove_resources';
      if ([c, f, fc].some(Number.isNaN)) return setFormErr('Use whole numbers: coins up to 1,000,000; food and cells up to 100,000.');
      if (removing && (c > p.coins || f > p.food || fc > p.fusion_cells)) return setFormErr('You cannot remove more than the player currently owns.');
      if (c + f + fc <= 0) return setFormErr(removing ? 'Enter at least one resource to remove.' : 'Grant at least one resource.');
      const summary: [string, string][] = [['Target', target]];
      const sign = removing ? '−' : '+';
      if (c) summary.push(['Coins', `${sign}${fmt(c)} (${fmt(p.coins)} → ${fmt(p.coins + (removing ? -c : c))})`]);
      if (f) summary.push(['Food', `${sign}${fmt(f)} (${fmt(p.food)} → ${fmt(p.food + (removing ? -f : f))})`]);
      if (fc) summary.push(['Fusion cells', `${sign}${fmt(fc)} (${fmt(p.fusion_cells)} → ${fmt(p.fusion_cells + (removing ? -fc : fc))})`]);
      setPending({ payload: { ...base, ...(c ? { coins: c } : {}), ...(f ? { food: f } : {}), ...(fc ? { fusion_cells: fc } : {}) }, summary });
    } else if (action === 'grant_card') {
      const n = intIn(copies, 99);
      if (Number.isNaN(n) || n < 1) return setFormErr('Copies must be a whole number from 1 to 99.');
      if (source === 'owned') {
        if (!owned) return setFormErr('Choose a card from this player\'s inventory.');
        if (owned.copies + n > 99) return setFormErr(`Player already has ${owned.copies}; the maximum is 99 copies.`);
        setPending({ payload: { ...base, source: 'owned', card_id: owned.id, copies: n }, summary: [['Target', target], ['Card', `${owned.shared_name || owned.name} (owned)`], ['Copies', `+${n} (${owned.copies} → ${owned.copies + n})`]] });
      } else {
        if (!entry) return setFormErr('Choose a card from the bestiary.');
        setPending({ payload: { ...base, source: 'catalog', identity: entry.identity, copies: n }, summary: [['Target', target], ['Card', `${entry.name} · ${entry.category}`], ['Copies', `+${n}`]] });
      }
    } else if (action === 'grant_cosmetic') {
      const n = intIn(copies, 99);
      const cosmetic = detail.cosmetic_catalog.find((c) => c.key === cosmeticKey);
      if (!cosmetic) return setFormErr('Choose a cosmetic from the catalog.');
      if (Number.isNaN(n) || n < 1) return setFormErr('Quantity must be a whole number from 1 to 99.');
      const has = Number(detail.cosmetics.find((c) => c.key === cosmeticKey)?.copies ?? 0);
      setPending({ payload: { ...base, cosmetic_key: cosmeticKey, quantity: n }, summary: [['Target', target], ['Cosmetic', `${cosmetic.name} · ${cosmetic.kind.replace('_', ' ')}`], ['Copies', `+${n} (${has} → ${has + n})`], ['Placement', 'Unequipped inventory; existing styles unchanged']] });
    } else if (action === 'grant_coin_shields') {
      const n = intIn(shields, 1000);
      if (Number.isNaN(n) || n < 1) return setFormErr('Grant between 1 and 1,000 Coin Shields.');
      const has = giftOptions?.coin_shields ?? 0;
      setPending({ payload: { ...base, quantity: n }, summary: [['Target', target], ['Coin Shields', `+${fmt(n)} (${fmt(has)} → ${fmt(has + n)})`], ['Use', 'Spent on an opted-in YouKnow or Blackjack loss, even if no coins are deducted']] });
    } else if (action === 'grant_avatar_cosmetic') {
      if (!giftOptions) return setFormErr('Avatar gift inventory is not available yet. Retry loading the player details.');
      const cosmetic = giftOptions.avatar_cosmetics.find((item) => item.type === avatarType && item.key === avatarKey);
      if (!cosmetic) return setFormErr('Choose a border or hat from the avatar catalog.');
      const alreadyOwned = giftOptions.owned_avatar_cosmetics.some((item) => item.type === cosmetic.type && item.key === cosmetic.key);
      if (alreadyOwned) return setFormErr('The player already owns this avatar style.');
      setPending({ payload: { ...base, cosmetic_type: cosmetic.type, cosmetic_key: cosmetic.key }, summary: [['Target', target], ['Avatar style', `${cosmetic.name} · ${cosmetic.type}`], ['Placement', 'Added to inventory; not equipped automatically']] });
    } else if (action === 'grant_username_effect') {
      if (!giftOptions) return setFormErr('Username effect options are not available yet. Retry loading the player details.');
      const effect = giftOptions.username_effects.find((item) => item.key === effectKey);
      if (!effect) return setFormErr('Choose a username effect.');
      if (effectDuration === 'permanent') {
        setPending({ payload: { ...base, effect_key: effect.key, duration: 'permanent' }, summary: [['Target', target], ['Username effect', effect.name], ['Duration', 'Permanent unlock; equips as the permanent style']] });
      } else {
        const priorUntil = giftOptions.temporary_username_effect_until ? Date.parse(giftOptions.temporary_username_effect_until) : 0;
        const expiry = new Date(Math.max(Date.now(), Number.isFinite(priorUntil) ? priorUntil : 0) + 30 * 24 * 60 * 60 * 1000);
        setPending({ payload: { ...base, effect_key: effect.key, duration: '30_days' }, summary: [['Target', target], ['Username effect', effect.name], ['Duration', `30 days · expected through ${expiry.toLocaleDateString()}`], ['Permanent style', 'Preserved and returns when the temporary effect expires']] });
      }
    } else if (action === 'grant_supporter_status') {
      const priorUntil = giftOptions?.supporter_until ? Date.parse(giftOptions.supporter_until) : 0;
      const expiry = new Date(Math.max(Date.now(), Number.isFinite(priorUntil) ? priorUntil : 0) + 30 * 24 * 60 * 60 * 1000);
      setPending({ payload: base, summary: [['Target', target], ['Supporter access', '30 days'], ['Expected through', expiry.toLocaleDateString()], ['Scope', 'Status only; no paid-pack contents are granted']] });
    } else {
      const u = username.trim();
      if (!USERNAME.test(u)) return setFormErr('Usernames are 3-24 letters, numbers, spaces, _ or -.');
      if (u === p.username) return setFormErr('That is already the username.');
      setPending({ payload: { ...base, username: u }, summary: [['Target', `${p.id.slice(0, 8)}...`], ['Username', `${p.username} → ${u}`]] });
    }
    setFailed('');
  };

  const submit = async () => {
    if (!pending || busyRef.current) return;
    busyRef.current = true; setBusy(true); setFailed('');
    try {
      if (action === 'grant_supporter_status') {
        const res = await adminPlayerSupporterGrant(p.id, pending.payload.request_id, pending.payload.reason);
        done(p, res.already_applied ? 'Already applied earlier. No duplicate was created.' : `30-day Supporter access granted to ${p.username}.`);
      } else {
        const res = await adminPlayerAdjust(action, pending.payload); // same payload + request_id on every retry
        done(res.player, res.already_applied ? 'Already applied earlier. No duplicate was created.' : `${ACTION_LABEL[action]} applied to ${res.player.username}.`);
      }
    } catch (e) { setFailed(errText(e)); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const safeClose = () => { if (!busyRef.current) close(); };

  if (pending) return <Modal title="Confirm change" eyebrow={ACTION_LABEL[action]} close={safeClose}>
    <dl className="ps-confirm" data-testid="text-confirm-summary">{pending.summary.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}<dt>Reason</dt><dd style={{ fontWeight: 600 }}>{pending.payload.reason}</dd></dl>
    <div className="row-sub" style={{ marginBottom: 10 }}>Request <span className="ps-mono">{pending.payload.request_id.slice(0, 8)}</span>. Retrying reuses this request, so it can only apply once.</div>
    {failed && <div className="notice error" role="alert" data-testid="error-support-action"><strong>Not confirmed.</strong> {failed}<br />The change may or may not have reached the server. Retry safely below.</div>}
    <div className="ps-foot">
      {!failed && <button className="btn ghost" disabled={busy} onClick={() => setPending(null)} data-testid="button-support-back">Back</button>}
      {failed && <button className="btn ghost" disabled={busy} onClick={safeClose} data-testid="button-support-abandon"><ArrowLeft size={15} />Back</button>}
      {failed ? <button className="btn" disabled={busy} onClick={() => void submit()} data-testid={`button-retry-${action}`}><RefreshCw size={15} />{busy ? 'Retrying...' : 'Retry same request'}</button>
        : <button className={action === 'remove_resources' ? 'btn danger' : 'btn'} disabled={busy} onClick={() => void submit()} data-testid={`button-confirm-${action}`}>{busy ? (action === 'remove_resources' ? 'Removing...' : 'Applying...') : action === 'remove_resources' ? 'Confirm and remove' : 'Confirm and apply'}</button>}
    </div>
  </Modal>;

  const title = action === 'grant_resources' ? 'Grant resources'
    : action === 'remove_resources' ? 'Remove resources'
    : action === 'grant_card' ? 'Grant card'
      : action === 'grant_cosmetic' ? 'Gift card style'
        : action === 'grant_coin_shields' ? 'Gift Coin Shields'
          : action === 'grant_avatar_cosmetic' ? 'Gift avatar style'
            : action === 'grant_username_effect' ? 'Gift username effect'
              : action === 'grant_supporter_status' ? 'Grant 30-day Supporter access'
              : 'Moderate username';
  return <Modal title={title} eyebrow={`For ${p.username}`} close={safeClose}>
    <form onSubmit={(e) => { e.preventDefault(); prepare(); }}>
      {(action === 'grant_resources' || action === 'remove_resources') && <>
        {action === 'remove_resources' && <div className="notice error" style={{ marginBottom: 10 }}>This permanently removes the selected coins, food, or Fusion Cells. The player’s balance cannot go below zero; review the exact amounts before confirming.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10 }}>
          <label className="field"><span>Coins (has {fmt(p.coins)})</span><input className="input" inputMode="numeric" type="number" min={0} max={action === 'remove_resources' ? p.coins : 1000000} step={1} value={coins} onChange={(e) => setCoins(e.target.value)} placeholder="0" data-testid={action === 'remove_resources' ? 'input-remove-coins' : 'input-grant-coins'} /></label>
          <label className="field"><span>Food (has {fmt(p.food)})</span><input className="input" inputMode="numeric" type="number" min={0} max={action === 'remove_resources' ? p.food : 100000} step={1} value={food} onChange={(e) => setFood(e.target.value)} placeholder="0" data-testid={action === 'remove_resources' ? 'input-remove-food' : 'input-grant-food'} /></label>
          <label className="field"><span>Cells (has {fmt(p.fusion_cells)})</span><input className="input" inputMode="numeric" type="number" min={0} max={action === 'remove_resources' ? p.fusion_cells : 100000} step={1} value={cells} onChange={(e) => setCells(e.target.value)} placeholder="0" data-testid={action === 'remove_resources' ? 'input-remove-cells' : 'input-grant-cells'} /></label>
        </div>
      </>}
      {action === 'grant_card' && <>
        <div className="ol-tabs" role="tablist" style={{ marginBottom: 10 }}>
          <button type="button" role="tab" aria-selected={source === 'owned'} className={`ol-tab ${source === 'owned' ? 'on' : ''}`} onClick={() => setSource('owned')} data-testid="tab-card-owned">Extra copies</button>
          <button type="button" role="tab" aria-selected={source === 'catalog'} className={`ol-tab ${source === 'catalog' ? 'on' : ''}`} onClick={() => setSource('catalog')} data-testid="tab-card-catalog">From bestiary</button>
        </div>
        {source === 'owned' ? <div className="ps-pick" data-testid="list-pick-owned">{!detail.cards.length ? <p className="row-sub" style={{ padding: 8 }}>No cards on this page of the collection.</p>
          : detail.cards.map((c) => <button type="button" key={c.id} className={cardId === c.id ? 'on' : ''} disabled={c.copies >= 99} onClick={() => setCardId(c.id)} data-testid={`button-pick-owned-${c.id}`}><span className="ps-ellipsis">{c.shared_name || c.name}</span><span className="ps-copies">x{c.copies}</span></button>)}</div>
          : <>
            <div className="ol-tabs" role="tablist" style={{ marginBottom: 8 }}>{(['animal', 'starter', 'fusion'] as AdminKind[]).map((k) => <button type="button" key={k} role="tab" aria-selected={kind === k} className={`ol-tab ${kind === k ? 'on' : ''}`} onClick={() => { setKind(k); setEntry(null); }} data-testid={`tab-card-kind-${k}`}>{k === 'animal' ? 'Animal' : k === 'starter' ? 'Starter' : 'Fusion'}</button>)}</div>
            <input className="input" value={catQ} onChange={(e) => setCatQ(e.target.value)} placeholder="Search bestiary" style={{ marginBottom: 8 }} data-testid="input-card-catalog-search" />
            {kind === 'fusion' && <div className="notice" style={{ margin: '0 0 8px' }}>Fusion restores require the player to own the recipe ingredients. The server will say if any are missing.</div>}
            {catErr ? <div className="notice error" role="alert">{catErr}</div> : <div className="ps-pick" style={{ opacity: catLoading ? .55 : 1 }} data-testid="list-pick-catalog">{!catalog.length ? <p className="row-sub" style={{ padding: 8 }}>{catLoading ? 'Loading...' : 'Nothing matches.'}</p>
              : catalog.map((c) => <button type="button" key={c.identity} className={entry?.identity === c.identity ? 'on' : ''} onClick={() => setEntry(c)} data-testid={`button-pick-catalog-${c.identity}`}><span className="ps-ellipsis">{c.name}</span><span className="row-sub" style={{ margin: 0 }}>{c.rarity} · {c.power}</span></button>)}</div>}
          </>}
        <label className="field"><span>Copies (1-99{owned && source === 'owned' ? `, has ${owned.copies}` : ''})</span><input className="input" type="number" inputMode="numeric" min={1} max={99} step={1} value={copies} onChange={(e) => setCopies(e.target.value)} data-testid="input-grant-copies" /></label>
      </>}
      {action === 'grant_cosmetic' && <>
        <label className="field"><span>Cosmetic</span><select className="input" value={cosmeticKey} onChange={(e) => setCosmeticKey(e.target.value)} required data-testid="select-grant-cosmetic">
          <option value="">Choose a cosmetic</option>
          {(['border', 'sticker', 'name_color', 'name_outline', 'footer_color', 'particle'] as const).map((kind) => <optgroup key={kind} label={kind === 'name_color' ? 'Name colors' : kind === 'name_outline' ? 'Name outlines' : kind === 'footer_color' ? 'Card footer colors' : kind === 'particle' ? 'Particle effects' : kind === 'border' ? 'Borders' : 'Stickers'}>
            {detail.cosmetic_catalog.filter((c) => c.kind === kind && !(c.kind === 'name_outline' && ['outline-black', 'outline-white'].includes(c.key))).map((c) => <option key={c.key} value={c.key}>{c.symbol} {c.name} (owns {detail.cosmetics.find((i) => i.key === c.key)?.copies ?? 0})</option>)}
          </optgroup>)}
        </select></label>
        <label className="field"><span>Quantity (1–99)</span><input className="input" type="number" inputMode="numeric" min={1} max={99} step={1} required value={copies} onChange={(e) => setCopies(e.target.value)} data-testid="input-grant-cosmetic-quantity" /></label>
        <p className="row-sub">Adds unequipped personal copies without spending resources, replacing styles, or changing artwork or Power.</p>
      </>}
      {action === 'grant_coin_shields' && <>
        <label className="field"><span>Coin Shields (has {fmt(giftOptions?.coin_shields)})</span><input className="input" type="number" inputMode="numeric" min={1} max={1000} step={1} required value={shields} onChange={(e) => setShields(e.target.value)} data-testid="input-grant-shields" /></label>
        <p className="row-sub">A shield is used when a player opts in and loses a YouKnow or Blackjack game, even if no coins are deducted.</p>
      </>}
      {action === 'grant_avatar_cosmetic' && <>
        <label className="field"><span>Style type</span><select className="input" value={avatarType} onChange={(e) => { setAvatarType(e.target.value as 'border' | 'hat'); setAvatarKey(''); }} data-testid="select-avatar-style-type">
          <option value="border">Avatar borders</option><option value="hat">Avatar hats</option>
        </select></label>
        <label className="field"><span>Avatar style</span><select className="input" value={avatarKey} onChange={(e) => setAvatarKey(e.target.value)} required data-testid="select-avatar-style">
          <option value="">Choose a {avatarType}</option>
          {giftOptions?.avatar_cosmetics.filter((item) => item.type === avatarType).map((item) => {
            const owned = giftOptions.owned_avatar_cosmetics.some((current) => current.type === item.type && current.key === item.key);
            return <option key={item.key} value={item.key} disabled={owned}>{item.name}{owned ? ' · already owned' : ''}</option>;
          })}
        </select></label>
        <p className="row-sub">Adds one catalog border or hat to the player’s collection. It stays unequipped until they choose it.</p>
      </>}
      {action === 'grant_username_effect' && <>
        <label className="field"><span>Username effect</span><select className="input" value={effectKey} onChange={(e) => setEffectKey(e.target.value)} required data-testid="select-username-effect">
          <option value="">Choose an effect</option>
          {giftOptions?.username_effects.map((effect) => <option key={effect.key} value={effect.key}>{effect.name}{effect.owned ? ' · already owned' : ''}</option>)}
        </select></label>
        <label className="field"><span>Gift duration</span><select className="input" value={effectDuration} onChange={(e) => setEffectDuration(e.target.value as 'permanent' | '30_days')} data-testid="select-username-effect-duration">
          <option value="permanent">Permanent unlock</option><option value="30_days">30 days</option>
        </select></label>
        <p className="row-sub">Permanent gifts unlock and equip the effect. A 30-day gift temporarily overlays the name style and leaves the permanent effect untouched; repeat temporary gifts extend the expiry.</p>
      </>}
      {action === 'grant_supporter_status' && <div className="notice">Grants 30 days of Supporter status only. It does not grant the unavailable Supporter Pack or its other contents; repeat grants extend the current expiry.</div>}
      {action === 'rename' && <label className="field"><span>New username</span><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={24} data-testid="input-rename-username" /><span className="row-sub" style={{ margin: 0 }}>3-24 letters, numbers, spaces, _ or -. Must be unique.</span></label>}
      <label className="field"><span>Support reason ({r.length}/240)</span><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={240} placeholder="Ticket ref and why this is needed" data-testid="support-reason" /></label>
      {formErr && <div className="notice error" role="alert" data-testid="error-support-form">{formErr}</div>}
      <div className="ps-foot"><button type="button" className="btn ghost" onClick={safeClose}>Cancel</button><button type="submit" className="btn" data-testid={`button-review-${action}`}>Review change</button></div>
    </form>
  </Modal>;
}
