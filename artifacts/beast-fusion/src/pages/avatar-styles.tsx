import { useEffect, useMemo, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { ArrowLeft, Check, CircleOff, Eye, Palette, Search, Sparkles } from 'lucide-react';
import { PlayerAvatar } from '@/components/player-avatar';
import { AVATAR_BORDER_STYLES } from '@/lib/avatar-cosmetics';
import { useAvatarHatStyles } from '@/lib/avatar-hats-db';
import { loadAvatarCosmeticInventory, type AvatarCosmeticInventory } from '@/lib/level-rewards';
import { cardImageUrl, requireDb, type Profile } from '@/lib/beast-db';
import './avatar-styles.css';

type Filter = 'all' | 'borders' | 'hats' | 'animated';
type HatSort = 'name_asc' | 'name_desc';
const HATS_PER_PAGE = 12;

export function AvatarStylesPage({ profile, refresh, notify }: {
  profile: Profile | null;
  refresh: () => void;
  notify: (text: string, tone?: 'error' | 'success') => void;
}) {
  const hatStyles = useAvatarHatStyles();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [hatSort, setHatSort] = useState<HatSort>('name_asc');
  const [hatPage, setHatPage] = useState(1);
  const [inventory, setInventory] = useState<AvatarCosmeticInventory | null>(null);
  const [inventoryError, setInventoryError] = useState('');
  const [previewBorder, setPreviewBorder] = useState<string | null>(profile?.avatar_border ?? null);
  const [previewHat, setPreviewHat] = useState<string | null>(profile?.avatar_hat ?? null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    let active = true;
    setInventory(null);
    setInventoryError('');
    loadAvatarCosmeticInventory()
      .then((value) => { if (active) setInventory(value); })
      .catch((error: unknown) => {
        if (active) setInventoryError(playerErrorMessage(error, 'Could not load unlocked avatar styles.'));
      });
    return () => { active = false; };
  }, [profile?.id]);

  useEffect(() => {
    setPreviewBorder(profile?.avatar_border ?? null);
    setPreviewHat(profile?.avatar_hat ?? null);
  }, [profile?.avatar_border, profile?.avatar_hat]);

  useEffect(() => {
    let active = true;
    cardImageUrl(profile?.avatar_url ?? null)
      .then((url) => { if (active) setAvatarUrl(url); })
      .catch(() => { if (active) setAvatarUrl(null); });
    return () => { active = false; };
  }, [profile?.avatar_url]);

  const query = search.trim().toLocaleLowerCase();
  const visibleBorders = useMemo(() => AVATAR_BORDER_STYLES.filter((style) =>
    (filter === 'all' || filter === 'borders' || (filter === 'animated' && style.animated)) &&
    style.name.toLocaleLowerCase().includes(query),
  ), [filter, query]);
  const matchingHats = useMemo(() => hatStyles.filter((style) =>
    (filter === 'all' || filter === 'hats') && style.name.toLocaleLowerCase().includes(query),
  ), [filter, query, hatStyles]);

  const borderOwned = new Set(inventory?.border_keys ?? []);
  const hatOwned = new Set(inventory?.hat_keys ?? []);
  const sortedBorders = useMemo(() => {
    const owned = new Set(inventory?.border_keys ?? []);
    return [...visibleBorders].sort((a, b) => Number(owned.has(b.key)) - Number(owned.has(a.key)));
  }, [visibleBorders, inventory]);
  const sortedHats = useMemo(() => [...matchingHats].sort((a, b) => {
    const aOwned = hatOwned.has(a.key);
    const bOwned = hatOwned.has(b.key);
    if (aOwned !== bOwned) return aOwned ? -1 : 1;
    const nameOrder = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    return hatSort === 'name_desc' ? -nameOrder : nameOrder;
  }), [matchingHats, hatSort, inventory?.hat_keys]);
  const hatPageCount = Math.max(1, Math.ceil(sortedHats.length / HATS_PER_PAGE));
  const visibleHats = sortedHats.slice((hatPage - 1) * HATS_PER_PAGE, hatPage * HATS_PER_PAGE);
  useEffect(() => { setHatPage(1); }, [filter, query, hatSort]);
  const name = profile?.username || 'Beast Friend';
  const hasUnsavedLook = previewBorder !== (profile?.avatar_border ?? null) || previewHat !== (profile?.avatar_hat ?? null);
  const selectedStylesOwned = (!previewBorder || borderOwned.has(previewBorder)) && (!previewHat || hatOwned.has(previewHat));
  const canSaveLook = Boolean(profile?.id && inventory && !inventoryError && !saving && hasUnsavedLook && selectedStylesOwned);

  const saveLook = async () => {
    if (!profile?.id || !inventory || saving) return;
    if (!selectedStylesOwned) {
      setSaveMessage('Unlock the selected styles before saving them.');
      return;
    }
    setSaving(true);
    setSaveMessage('');
    try {
      const db = requireDb();
      const update = { avatar_border: previewBorder, avatar_hat: previewHat };
      const { error } = await db.from('profiles').update(update).eq('id', profile.id);
      if (error) throw error;
      const { data: saved, error: verifyError } = await db.from('profiles')
        .select('avatar_border,avatar_hat')
        .eq('id', profile.id)
        .maybeSingle();
      if (verifyError) throw verifyError;
      if (!saved || saved.avatar_border !== previewBorder || saved.avatar_hat !== previewHat) {
        throw new Error('Your avatar look could not be confirmed. Please try saving again.');
      }
      setSaveMessage('Avatar look saved.');
      notify('Avatar look saved.', 'success');
      refresh();
    } catch (error) {
      const message = playerErrorMessage(error, 'Could not save your avatar look.');
      setSaveMessage(message);
      notify(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const filterOptions: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All styles', count: AVATAR_BORDER_STYLES.length + hatStyles.length },
    { key: 'borders', label: 'Borders', count: AVATAR_BORDER_STYLES.length },
    { key: 'hats', label: 'Hats', count: hatStyles.length },
    { key: 'animated', label: 'Animated borders', count: AVATAR_BORDER_STYLES.filter((style) => style.animated).length },
  ];

  return <div className="page-wrap avatar-style-page">
    <div className="avatar-style-topline">
      <Link href="/profile" className="btn secondary"><ArrowLeft size={15} />Back to profile</Link>
      <Link href="/settings" className="btn secondary"><Palette size={15} />Edit profile</Link>
    </div>

    <header className="avatar-style-heading">
      <div>
        <div className="eyebrow">Cosmetic catalog · choose and save your look</div>
        <h1>Avatar style gallery</h1>
        <p className="subhead">Preview any border or hat, clear either one, then save your unlocked choices to your avatar.</p>
      </div>
      <div className="avatar-style-count"><Sparkles size={16} />{AVATAR_BORDER_STYLES.length} borders · {hatStyles.length} hats</div>
    </header>

    <section className="avatar-style-current panel" aria-label="Live avatar preview">
      <div className="avatar-style-live">
        <PlayerAvatar name={name} imageUrl={avatarUrl} borderKey={previewBorder} hatKey={previewHat} size={82} decorative />
        <span><Eye size={13} />Live preview</span>
      </div>
      <div className="avatar-style-current-copy">
        <div className="eyebrow">Mix and match a look</div>
        <h2>{name}</h2>
        <p className="row-sub">Border: {AVATAR_BORDER_STYLES.find((style) => style.key === previewBorder)?.name ?? 'None'} · Hat: {hatStyles.find((style) => style.key === previewHat)?.name ?? 'None'}</p>
        <p className="avatar-style-note">Choose an unlocked style, or clear either slot. Your saved avatar changes only when you press Save avatar look.</p>
        <div className="avatar-style-actions">
          <div className="avatar-style-clear-actions">
            <button type="button" className="btn ghost" onClick={() => { setPreviewBorder(null); setSaveMessage(''); }} disabled={previewBorder === null || saving} data-testid="button-avatar-style-no-border"><CircleOff size={15} />No border</button>
            <button type="button" className="btn ghost" onClick={() => { setPreviewHat(null); setSaveMessage(''); }} disabled={previewHat === null || saving} data-testid="button-avatar-style-no-hat"><CircleOff size={15} />No hat</button>
          </div>
          <button type="button" className="btn" onClick={() => void saveLook()} disabled={!canSaveLook} data-testid="button-save-avatar-look">
            {saving ? 'Saving…' : 'Save avatar look'} <Check size={15} />
          </button>
        </div>
        <p className={`avatar-style-save-status ${saveMessage.includes('saved') ? 'success' : ''}`} role="status" aria-live="polite" data-testid="text-avatar-style-save-status">
          {saveMessage || (!hasUnsavedLook ? 'Your choices match your saved avatar.' : selectedStylesOwned ? 'Preview ready · save to apply.' : 'Locked styles can be previewed but not saved.')}
        </p>
      </div>
    </section>

    <div className="avatar-style-tools">
      <div className="avatar-style-filters" role="group" aria-label="Avatar style category">
        {filterOptions.map((option) => <button key={option.key} type="button" className={`avatar-style-filter ${filter === option.key ? 'active' : ''}`} aria-pressed={filter === option.key} onClick={() => setFilter(option.key)} data-testid={`filter-avatar-styles-${option.key}`}>
          {option.label}<span>{option.count}</span>
        </button>)}
      </div>
      <label className="avatar-style-search"><Search size={16} /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a border or hat…" aria-label="Search avatar styles" data-testid="input-avatar-style-search" /></label>
      {(filter === 'all' || filter === 'hats') && <label className="avatar-style-sort"><span>Sort hats</span><select className="select" value={hatSort} onChange={event => setHatSort(event.target.value as HatSort)} data-testid="select-avatar-hat-sort">
        <option value="name_asc">Name · A to Z</option>
        <option value="name_desc">Name · Z to A</option>
      </select></label>}
    </div>

    {inventoryError && <div className="notice error" role="status">Style previews are available, but unlock status could not be loaded. {inventoryError}</div>}

    {visibleBorders.length > 0 && <section className="avatar-style-section" aria-labelledby="avatar-borders-heading">
      <div className="avatar-style-section-head"><div><div className="eyebrow">Frames and effects</div><h2 id="avatar-borders-heading">Avatar borders</h2></div><span className="row-sub">{visibleBorders.length} shown</span></div>
      <div className="avatar-style-grid" data-testid="grid-avatar-borders">
        {sortedBorders.map((style) => {
          const unlocked = borderOwned.has(style.key);
          const selected = previewBorder === style.key;
          return <button key={style.key} type="button" className={`avatar-style-card ${selected ? 'previewing' : ''}`} onClick={() => setPreviewBorder(style.key)} aria-pressed={selected} data-testid={`preview-avatar-border-${style.key}`}>
            <span className="avatar-style-swatch"><PlayerAvatar name={name} imageUrl={avatarUrl} borderKey={style.key} hatKey={previewHat} size={58} decorative /></span>
            <span className="avatar-style-card-name">{style.name}</span>
            <span className="avatar-style-meta">{style.animated ? 'Animated border' : 'Border'}</span>
             <span className={`avatar-style-unlock ${unlocked ? 'owned' : ''}`}>{inventory ? unlocked ? 'Unlocked' : 'Level reward' : 'Preview'}</span>
          </button>;
        })}
      </div>
    </section>}

    {visibleHats.length > 0 && <section className="avatar-style-section" aria-labelledby="avatar-hats-heading">
      <div className="avatar-style-section-head"><div><div className="eyebrow">Headwear and extras</div><h2 id="avatar-hats-heading">Hats & headwear</h2></div><span className="row-sub">{visibleHats.length} of {matchingHats.length} shown</span></div>
      {matchingHats.length > HATS_PER_PAGE && <div className="avatar-style-pagination" aria-label="Avatar hat pages">
        <span>Showing {(hatPage - 1) * HATS_PER_PAGE + 1}–{Math.min(hatPage * HATS_PER_PAGE, sortedHats.length)} of {sortedHats.length}</span>
        <div><button type="button" className="btn ghost" onClick={() => setHatPage(page => Math.max(1, page - 1))} disabled={hatPage <= 1} data-testid="button-avatar-hat-previous">Previous</button><span>Page {hatPage} of {hatPageCount}</span><button type="button" className="btn ghost" onClick={() => setHatPage(page => Math.min(hatPageCount, page + 1))} disabled={hatPage >= hatPageCount} data-testid="button-avatar-hat-next">Next</button></div>
      </div>}
      <div className="avatar-style-grid hats" data-testid="grid-avatar-hats">
        {visibleHats.map((style) => {
          const unlocked = hatOwned.has(style.key);
          const selected = previewHat === style.key;
          return <button key={style.key} type="button" className={`avatar-style-card ${selected ? 'previewing' : ''}`} onClick={() => setPreviewHat(style.key)} aria-pressed={selected} data-testid={`preview-avatar-hat-${style.key}`}>
            <span className="avatar-style-swatch"><PlayerAvatar name={name} imageUrl={avatarUrl} borderKey={previewBorder} hatKey={style.key} size={58} decorative /></span>
            <span className="avatar-style-card-name">{style.name}</span>
            <span className="avatar-style-meta">Hat</span>
             <span className={`avatar-style-unlock ${unlocked ? 'owned' : ''}`}>{inventory ? unlocked ? 'Unlocked' : style.unlockLabel ?? 'Level reward' : 'Preview'}</span>
          </button>;
        })}
      </div>
    </section>}

    {visibleBorders.length === 0 && matchingHats.length === 0 && <div className="empty-state avatar-style-empty">No avatar styles match “{search}”.</div>}
    <p className="avatar-style-footer">All styles are cosmetic. Level milestones unlock a random border or hat; saving changes only your equipped avatar look and never spends rewards.</p>
  </div>;
}
