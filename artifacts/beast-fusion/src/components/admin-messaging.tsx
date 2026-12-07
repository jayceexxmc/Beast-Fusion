import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw, Search, Send, Trash2, Users } from 'lucide-react';
import { adminCatalog, adminPlayers, type AdminCatalogEntry, type AdminPlayer } from '@/lib/admin-db';
import { cosmeticsState, type CosmeticDefinition } from '@/lib/cosmetics-db';
import { inboxSentMessages, sendInboxMessage, type AdminInboxGiftKind, type InboxMessage } from '@/lib/inbox-db';
import { useEconomy } from '@/components/economy-provider';
import { loadAdminTrophyCatalog } from '@/lib/trophies-db';
import type { Trophy } from '@/components/trophies-ui';
import { variantCatalog, type CardVariant } from '@/lib/discovery-art-db';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const MAX: Record<AdminInboxGiftKind, number> = { coins: 1_000_000, food: 10_000, fusion_cells: 10_000, medals: 1_000_000, gems: 1_000_000, card: 99, variant: 99, cosmetic: 20, crate: 20, trophy: 99, shop_item: 10 };
const LABEL: Record<AdminInboxGiftKind, string> = { coins: 'Coins', food: 'Food', fusion_cells: 'Fusion Cells', medals: 'Decathlon Medals', gems: 'Trophy Wars Gems', card: 'Animal card', variant: 'Variant card', cosmetic: 'Cosmetic', crate: 'Crate', trophy: 'Trophy', shop_item: 'Paid shop item' };
const PAID_SHOP_ITEMS = [
  { sku: 'coins-20000', label: '20,000 coins · $5 pack', max: 10 },
  { sku: 'custom-voucher', label: 'Custom-card voucher · $5 each', max: 10 },
  { sku: 'custom-trophy-voucher', label: 'Custom-trophy voucher · $2', max: 1 },
  { sku: 'fusion-cells-5', label: '5 Fusion Cells · $1 pack', max: 10 },
  { sku: 'fusion-cells-20', label: '20 Fusion Cells · $3 pack', max: 10 },
  { sku: 'fusion-cells-50', label: '50 Fusion Cells · $5 pack', max: 10 },
  { sku: 'coin-shield-1', label: '1 Coin Shield · $1 pack', max: 10 },
  { sku: 'coin-shield-3', label: '3 Coin Shields · $2 pack', max: 10 },
  { sku: 'coin-shield-10', label: '10 Coin Shields · $5 pack', max: 10 },
  { sku: 'supporter-30', label: '30-day Supporter Pack · $5', max: 1 },
  { sku: 'mythic-fusion', label: 'Undiscovered Triple-Element Mythic Fusion · $2', max: 1 },
  { sku: 'devotional-pack-30', label: '30 Day Devotional Generator Pack · $10', max: 1 },
  { sku: 'daily-spin-paid', label: 'Additional daily spinner spin · $1 each', max: 10 },
  { sku: 'cloudflare-art-retries', label: 'Cloudflare Art Retry Pack · $1 each', max: 10 },
] as const;
type Row = {
  uid: number; kind: AdminInboxGiftKind; quantity: number; key: string; label: string;
  finish?: 'standard' | 'golden' | 'monochrome';
  form?: 'standard' | 'invaluable' | 'monochrome';
};

export function AdminMessaging({ notify }: { notify: Notify }) {
  const [sentVersion, setSentVersion] = useState(0);
  return <div className="page-wrap">
    <div className="page-heading"><div><div className="eyebrow">Admin · messaging</div><h1>Messages and gifts</h1><p className="subhead">Send a plain-text message to one explorer or to every current player. Gifts are claimed once by each recipient.</p></div></div>
    <MessageComposer notify={notify} onSent={() => setSentVersion((v) => v + 1)} />
    <SentHistory version={sentVersion} />
  </div>;
}

function PlayerPicker({ value, onPick }: { value: AdminPlayer | null; onPick: (p: AdminPlayer | null) => void }) {
  const [q, setQ] = useState(''); const [list, setList] = useState<AdminPlayer[]>([]); const [err, setErr] = useState('');
  const search = async () => { try { setList((await adminPlayers(q.trim(), 1)).players); setErr(''); } catch (e) { setErr(errText(e)); } };
  if (value) return <div className="eco-row"><div className="row-main"><div className="row-title">{value.username}</div><div className="row-sub">Level {value.level}</div></div><button type="button" className="btn ghost" onClick={() => onPick(null)} data-testid="button-clear-recipient">Change</button></div>;
  return <div>
    <div style={{ display: 'flex', gap: 8 }}><input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} placeholder="Search username" data-testid="input-recipient-search" /><button type="button" className="btn secondary" onClick={() => void search()} data-testid="button-recipient-search"><Search size={15} /></button></div>
    {err && <div className="notice error" role="alert">{err}</div>}
    {list.map((p) => <button type="button" key={p.id} className="eco-row eco-open" style={{ width: '100%', textAlign: 'left' }} onClick={() => onPick(p)} data-testid={`button-pick-${p.id}`}><div className="row-main"><div className="row-title">{p.username}</div><div className="row-sub">Level {p.level} · {p.coins} coins</div></div></button>)}
  </div>;
}

function CardKeyPicker({ onPick }: { onPick: (e: AdminCatalogEntry) => void }) {
  const [q, setQ] = useState(''); const [list, setList] = useState<AdminCatalogEntry[]>([]); const [err, setErr] = useState('');
  const search = async () => { try { setList((await adminCatalog('animal', q.trim(), 1)).entries.slice(0, 8)); setErr(''); } catch (e) { setErr(errText(e)); } };
  return <div style={{ gridColumn: '1 / -1' }}>
    <div style={{ display: 'flex', gap: 8 }}><input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} placeholder="Search animal catalog" data-testid="input-card-search" /><button type="button" className="btn secondary" onClick={() => void search()}><Search size={15} /></button></div>
    {err && <div className="notice error" role="alert">{err}</div>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{list.map((c) => <button type="button" key={c.id} className="pill" onClick={() => { onPick(c); setList([]); }} data-testid={`button-card-${c.id}`}>{c.name} · {c.element}</button>)}</div>
  </div>;
}

function VariantKeyPicker({ onPick }: { onPick: (variant: CardVariant) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<CardVariant[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const search = async () => {
    setBusy(true);
    try { setList((await variantCatalog(null, q.trim(), 0, 40)).entries); setErr(''); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  return <div style={{ gridColumn: '1 / -1' }}>
    <div style={{ display: 'flex', gap: 8 }}>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} placeholder="Search variant catalog" data-testid="input-variant-search" />
      <button type="button" className="btn secondary" onClick={() => void search()} disabled={busy} data-testid="button-variant-search"><Search size={15} />{busy ? 'Searching…' : 'Search'}</button>
    </div>
    {err && <div className="notice error" role="alert">{err}</div>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
      {list.map((variant) => {
        const stats = variant.effective_stats ?? variant.standalone_stats;
        const parent = variant.parent_identity ? `${variant.parent_name} · ` : '';
        const label = `${parent}${variant.label}${stats ? ` · ${stats.rarity} · Power ${stats.power}` : ''}${variant.active ? '' : ' · inactive'}`;
        return <button type="button" key={variant.id} className="pill" onClick={() => { onPick(variant); setList([]); }} data-testid={`button-variant-${variant.id}`}>{label}</button>;
      })}
      {list.length === 0 && !busy && !err && <span className="row-sub">Search the catalog to choose a variant.</span>}
    </div>
  </div>;
}

function GiftEditor({ rows, setRows, cosmetics, trophies, onShopItemSelect }: { rows: Row[]; setRows: (r: Row[]) => void; cosmetics: CosmeticDefinition[]; trophies: Trophy[]; onShopItemSelect: () => void }) {
  const eco = useEconomy();
  const crates = (eco.state?.crates ?? []).filter((crate) => crate.enabled !== false && !crate.reward_only);
  const uid = useRef(0);
  const upd = (u: number, patch: Partial<Row>) => setRows(rows.map((r) => r.uid === u ? { ...r, ...patch } : r));
  return <div>
    <div className="section-head" style={{ marginTop: 14 }}><h3>Gifts · {rows.length}/8</h3>
      <button type="button" className="btn secondary" disabled={rows.length >= 8} onClick={() => setRows([...rows, { uid: ++uid.current, kind: 'coins', quantity: 100, key: '', label: '' }])} data-testid="button-add-gift"><Plus size={15} /> Add gift</button></div>
    {rows.map((r, i) => <div key={r.uid} className="soft-panel" style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 8, alignItems: 'end' }} data-testid={`row-gift-${i}`}>
      <label className="field"><span>Type</span><select className="input" value={r.kind} onChange={(e) => {
        const kind = e.target.value as AdminInboxGiftKind;
         upd(r.uid, { kind, key: '', label: '', quantity: 1, finish: kind === 'card' ? 'standard' : undefined, form: kind === 'trophy' ? 'standard' : undefined });
        if (kind === 'shop_item') onShopItemSelect();
      }} data-testid={`select-gift-kind-${i}`}>{(Object.keys(LABEL) as AdminInboxGiftKind[]).map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}</select></label>
      {r.kind === 'shop_item' && <label className="field"><span>Paid shop offer</span><select className="input" value={r.key} onChange={(e) => {
        const item = PAID_SHOP_ITEMS.find((product) => product.sku === e.target.value);
        upd(r.uid, { key: e.target.value, label: item?.label.split(' · ')[0] ?? '', quantity: item?.max === 1 ? 1 : r.quantity });
      }} data-testid={`select-gift-shop-item-${i}`}><option value="">Choose…</option>{PAID_SHOP_ITEMS.map((item) => <option key={item.sku} value={item.sku}>{item.label}</option>)}</select></label>}
      <label className="field"><span>{r.kind === 'shop_item' ? `Packs / spins (max ${PAID_SHOP_ITEMS.find((item) => item.sku === r.key)?.max ?? 10})` : `Quantity (max ${MAX[r.kind].toLocaleString()})`}</span><input className="input" type="number" min={1} max={r.kind === 'shop_item' ? PAID_SHOP_ITEMS.find((item) => item.sku === r.key)?.max ?? 10 : MAX[r.kind]} value={r.quantity} onChange={(e) => upd(r.uid, { quantity: Math.floor(Number(e.target.value)) || 0 })} data-testid={`input-gift-qty-${i}`} /></label>
      {r.kind === 'cosmetic' && <label className="field"><span>Style</span><select className="input" value={r.key} onChange={(e) => upd(r.uid, { key: e.target.value, label: cosmetics.find((c) => c.key === e.target.value)?.name ?? '' })} data-testid={`select-gift-cosmetic-${i}`}><option value="">Choose…</option>{cosmetics.map((c) => <option key={c.key} value={c.key}>{c.symbol} {c.name} ({c.kind})</option>)}</select></label>}
      {r.kind === 'crate' && <label className="field"><span>Crate</span><select className="input" value={r.key} onChange={(e) => upd(r.uid, { key: e.target.value, label: crates.find((c) => c.key === e.target.value)?.name ?? '' })} data-testid={`select-gift-crate-${i}`}><option value="">Choose…</option>{crates.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>}
       {r.kind === 'trophy' && <>
         <label className="field"><span>Trophy</span><select className="input" value={r.key} onChange={(e) => upd(r.uid, { key: e.target.value, label: trophies.find(t => t.id === e.target.value)?.name ?? '' })} data-testid={`select-gift-trophy-${i}`}><option value="">Choose…</option>{trophies.map(t => <option key={t.id} value={t.id}>{t.name}{t.active ? '' : ' (inactive)'}</option>)}</select></label>
         <label className="field"><span>Trophy type</span><select className="input" value={r.form ?? 'standard'} onChange={(e) => upd(r.uid, { form: e.target.value as Row['form'] })} data-testid={`select-gift-trophy-form-${i}`}><option value="standard">Standard</option><option value="invaluable">Invaluable</option><option value="monochrome">Monochrome</option></select></label>
       </>}
       {r.kind === 'card' && <>
         <label className="field"><span>Card finish</span><select className="input" value={r.finish ?? 'standard'} onChange={(e) => upd(r.uid, { finish: e.target.value as Row['finish'] })} data-testid={`select-gift-card-finish-${i}`}><option value="standard">Standard</option><option value="golden">Golden</option><option value="monochrome">Monochrome</option></select></label>
         {r.key ? <div className="field"><span>Card</span><div className="eco-row"><span className="row-title">{r.label}</span><button type="button" className="text-link eco-linkbtn" onClick={() => upd(r.uid, { key: '', label: '' })}>Change</button></div></div> : <CardKeyPicker onPick={(c) => upd(r.uid, { key: c.id, label: c.name })} />}
       </>}
       {r.kind === 'variant' && (r.key ? <div className="field"><span>Variant card</span><div className="eco-row"><span className="row-title">{r.label}</span><button type="button" className="text-link eco-linkbtn" onClick={() => upd(r.uid, { key: '', label: '' })}>Change</button></div></div> : <VariantKeyPicker onPick={(variant) => {
         const stats = variant.effective_stats ?? variant.standalone_stats;
         const parent = variant.parent_identity ? `${variant.parent_name} · ` : '';
         upd(r.uid, { key: variant.id, label: `${parent}${variant.label}${stats ? ` · ${stats.rarity}` : ''}` });
       }} />)}
      <button type="button" className="btn ghost" onClick={() => setRows(rows.filter((x) => x.uid !== r.uid))} aria-label="Remove gift" data-testid={`button-remove-gift-${i}`}><Trash2 size={15} /> Remove</button>
    </div>)}
    {rows.some((row) => row.kind === 'shop_item') && <p className="row-sub" data-testid="text-shop-gift-note">Shop support gifts go to one player at a time. They grant the listed item without creating a checkout or payment receipt.</p>}
  </div>;
}

function validate(title: string, body: string, rows: Row[]): string {
  if (!title.trim()) return 'Title is required.';
  if (title.length > 120) return 'Title is over 120 characters.';
  if (!body.trim()) return 'Message body is required.';
  if (body.length > 4000) return 'Body is over 4000 characters.';
  if (rows.length > 8) return 'At most 8 gifts.';
  for (const r of rows) {
    const shopItem = r.kind === 'shop_item' ? PAID_SHOP_ITEMS.find((item) => item.sku === r.key) : null;
    const max = r.kind === 'shop_item' ? shopItem?.max ?? 10 : MAX[r.kind];
    if (!Number.isInteger(r.quantity) || r.quantity < 1 || r.quantity > max) return `${LABEL[r.kind]} quantity must be 1 to ${max.toLocaleString()}.`;
    if ((r.kind === 'card' || r.kind === 'variant' || r.kind === 'cosmetic' || r.kind === 'crate' || r.kind === 'trophy' || r.kind === 'shop_item') && !r.key) return `Choose which ${LABEL[r.kind].toLowerCase()} to send.`;
  }
  if (rows.filter((r) => r.kind === 'crate').reduce((n, r) => n + r.quantity, 0) > 20) return 'Combined crates cannot exceed 20.';
  return '';
}

function MessageComposer({ notify, onSent }: { notify: Notify; onSent: () => void }) {
  const [audience, setAudience] = useState<'player' | 'all'>('player');
  const [target, setTarget] = useState<AdminPlayer | null>(null);
  const [title, setTitle] = useState(''); const [body, setBody] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [cosmetics, setCosmetics] = useState<CosmeticDefinition[]>([]); const [cosErr, setCosErr] = useState('');
  const [trophies, setTrophies] = useState<Trophy[]>([]);
  const [trophyError, setTrophyError] = useState('');
  const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const req = useRef<{ sig: string; id: string } | null>(null);
  useEffect(() => {
    cosmeticsState().then((s) => setCosmetics(s.catalog.filter((c) =>
      !(c.kind === 'name_outline' && ['outline-black', 'outline-white'].includes(c.key))
    ))).catch((e) => setCosErr(errText(e)));
  }, []);
   useEffect(() => { loadAdminTrophyCatalog().then((items) => setTrophies(items.filter((trophy) => trophy.is_public !== false))).catch((e) => setTrophyError(errText(e))); }, []);
  const gifts = useMemo(() => rows.map((r) => ({
    kind: r.kind, quantity: r.quantity, ...(r.key ? { key: r.key } : {}),
    ...(r.kind === 'card' ? { finish: r.finish ?? 'standard' } : {}),
    ...(r.kind === 'trophy' ? { form: r.form ?? 'standard' } : {}),
  })), [rows]);
  const hasShopGift = rows.some((row) => row.kind === 'shop_item');
  const problem = validate(title, body, rows)
    || (hasShopGift && audience === 'all' ? 'Paid shop support gifts can only be sent to one player at a time.' : '')
    || (audience === 'player' && !target ? 'Choose a recipient.' : '');
  const send = async () => {
    if (problem || busy) return;
    const payload = { audience, ...(audience === 'player' ? { target_id: target!.id } : {}), title: title.trim(), body, gifts };
    const sig = JSON.stringify(payload);
    if (req.current?.sig !== sig) req.current = { sig, id: crypto.randomUUID() };
    setBusy(true); setError('');
    try {
      const r = await sendInboxMessage({ ...payload, request_id: req.current.id });
      req.current = null;
      notify(r.already_applied ? 'That message was already sent. No duplicate created.' : `Sent to ${r.recipients} player${r.recipients === 1 ? '' : 's'}.`, 'success');
      setTitle(''); setBody(''); setRows([]); setConfirm(false); onSent();
    } catch (e) { setError(errText(e)); notify(errText(e), 'error'); }
    finally { setBusy(false); }
  };
  return <section className="panel" data-testid="panel-composer">
    <div className="ol-tabs" role="radiogroup" aria-label="Audience">
      <button type="button" role="radio" aria-checked={audience === 'player'} className={`ol-tab ${audience === 'player' ? 'on' : ''}`} onClick={() => { setAudience('player'); setConfirm(false); }} data-testid="radio-audience-player">One player</button>
      <button type="button" role="radio" aria-checked={audience === 'all'} className={`ol-tab ${audience === 'all' ? 'on' : ''}`} disabled={hasShopGift} onClick={() => setAudience('all')} data-testid="radio-audience-all"><Users size={14} /> All current players</button>
    </div>
    {audience === 'player' ? <PlayerPicker value={target} onPick={setTarget} /> : <p className="row-sub">Goes to every player who exists at send time. Players who sign up later will not receive it.</p>}
    <label className="field"><span>Title · {title.length}/120</span><input className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} data-testid="input-message-title" /></label>
    <label className="field"><span>Message (plain text) · {body.length}/4000</span><textarea className="input" rows={6} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} data-testid="input-message-body" /></label>
    {cosErr && <div className="notice error" role="alert">Cosmetic catalog unavailable: {cosErr}</div>}
    <GiftEditor rows={rows} setRows={setRows} cosmetics={cosmetics} trophies={trophies} onShopItemSelect={() => { setAudience('player'); setConfirm(false); }} />
    {trophyError && <p className="row-sub" role="status">Trophy gifts are unavailable: {trophyError}</p>}
    {problem && <p className="row-sub" role="status" data-testid="text-composer-problem">{problem}</p>}
    {error && <div className="notice error" role="alert" data-testid="error-send">Send failed: {error}. Retrying sends the same request and will not duplicate.</div>}
    {confirm && audience === 'all' ? <div className="notice" role="alertdialog" aria-label="Confirm broadcast" style={{ marginTop: 12 }}>
      <strong>Broadcast to all current players?</strong> {rows.length ? `Each recipient can claim ${rows.length} gift${rows.length === 1 ? '' : 's'}.` : 'No gifts attached.'} This cannot be unsent.
      <div className="mg-actions" style={{ marginTop: 10 }}><button className="btn" disabled={busy} onClick={() => void send()} data-testid="button-confirm-broadcast">{busy ? 'Sending…' : 'Confirm broadcast'}</button><button className="btn secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button></div>
    </div> : <div className="mg-actions" style={{ marginTop: 12 }}><button className="btn" disabled={!!problem || busy} onClick={() => audience === 'all' ? setConfirm(true) : void send()} data-testid="button-send-message"><Send size={15} />{busy ? 'Sending…' : audience === 'all' ? 'Review broadcast' : 'Send message'}</button></div>}
  </section>;
}

type Sent = InboxMessage & { recipients: number; read_count: number; claimed_count: number };
function SentHistory({ version }: { version: number }) {
  const [page, setPage] = useState(0); const [list, setList] = useState<Sent[]>([]); const [total, setTotal] = useState(0);
  const [err, setErr] = useState(''); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); try { const r = await inboxSentMessages(page); setList(r.messages); setTotal(r.total); setErr(''); } catch (e) { setErr(errText(e)); } finally { setLoading(false); } }, [page]);
  useEffect(() => { void load(); }, [load, version]);
  const pages = Math.max(1, Math.ceil(total / 20));
  return <section className="panel" style={{ marginTop: 16 }} data-testid="panel-sent">
    <div className="section-head" style={{ marginTop: 0 }}><h2>Sent · {total}</h2><button className="btn ghost" onClick={() => void load()} data-testid="button-refresh-sent"><RefreshCw size={15} /></button></div>
    {err && <div className="notice error" role="alert">{err} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}
    {loading && !list.length ? <div className="loading-shimmer" /> : !list.length ? <p className="row-sub">Nothing sent yet.</p>
      : list.map((m) => <div key={m.id} className="eco-row" data-testid={`row-sent-${m.id}`}><div className="row-main"><div className="row-title">{m.title}</div><div className="row-sub">{new Date(m.sent_at).toLocaleString()} · {m.audience === 'all' ? 'All players' : 'One player'} · {m.recipients} recipients · {m.read_count} read{m.gifts.length ? ` · ${m.claimed_count} claimed · ${m.gifts.length} gifts` : ''}</div></div></div>)}
    {pages > 1 && <div className="mg-actions" style={{ marginTop: 10 }}><button className="btn secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span className="row-sub">Page {page + 1} of {pages}</span><button className="btn secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
  </section>;
}
