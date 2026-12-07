import { useEffect, useMemo, useState } from 'react';
import { Droplets, Mountain, Plus, Sparkles, Wind } from 'lucide-react';
import './_group.css';

type ElementType = 'Air' | 'Water' | 'Earth';
type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical';
type Card = {
  id: string;
  name: string;
  element: ElementType;
  secondary_element?: ElementType | null;
  rarity: Rarity;
  power: number;
  copies: number;
  species: string;
  symbol: string;
};

const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'];
const RARITY_LABEL: Record<Rarity, string> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythical: 'Mythical' };
const CARDS: Card[] = [
  { id: 'breeze-hare', name: 'Breeze Hare', element: 'Air', rarity: 'uncommon', power: 4, copies: 3, species: 'Hare', symbol: '⌁' },
  { id: 'coral-otter', name: 'Coral Otter', element: 'Water', rarity: 'rare', power: 6, copies: 2, species: 'Otter', symbol: '◉' },
  { id: 'mossback-tortoise', name: 'Mossback Tortoise', element: 'Earth', rarity: 'epic', power: 5, copies: 2, species: 'Tortoise', symbol: '◒' },
  { id: 'moonlit-heron', name: 'Moonlit Heron', element: 'Air', secondary_element: 'Water', rarity: 'legendary', power: 8, copies: 2, species: 'Heron', symbol: '⋔' },
];
const TITLES = ['Wild', 'Moonlit', 'Bramble', 'Golden', 'Misty', 'Starlit', 'Radiant', 'Dawn', 'Twilight', 'Silver', 'Coral', 'Willow'];
const ElementIcon = ({ element, size = 11 }: { element: ElementType; size?: number }) => {
  const Icon = element === 'Water' ? Droplets : element === 'Earth' ? Mountain : Wind;
  return <Icon size={size} />;
};

function rarityName(rarity: string): Rarity {
  return RARITIES.includes(rarity as Rarity) ? rarity as Rarity : 'common';
}

function RarityBadge({ rarity, compact = false }: { rarity: string; compact?: boolean }) {
  const normalized = rarityName(rarity);
  return <span className={`rarity-badge r-${normalized} ${compact ? 'compact' : ''}`}>
    <RaritySymbol rarity={normalized} size={compact ? 12 : 13} />{!compact && <span>{RARITY_LABEL[normalized]}</span>}
  </span>;
}

function RaritySymbol({ rarity, size }: { rarity: Rarity; size: number }) {
  const shape: Record<Rarity, React.ReactNode> = {
    common: <circle cx="10" cy="10" r="7.5" fill="#8a5a33" stroke="#5c3a1f" strokeWidth="1.4" />,
    uncommon: <rect x="3" y="3" width="14" height="14" rx="1.5" fill="#3d8b45" stroke="#245c2b" strokeWidth="1.4" />,
    rare: <path d="M10 2.4 18 17H2Z" fill="#2f6cc0" stroke="#1d4a8a" strokeWidth="1.4" strokeLinejoin="round" />,
    epic: <path d="M10 1.8 18.2 10 10 18.2 1.8 10Z" fill="#7b3fb6" stroke="#53267f" strokeWidth="1.4" />,
    legendary: <path d="m10 1.5 2.5 5.6 6.1.6-4.6 4.1 1.3 6-5.3-3.1-5.3 3.1 1.3-6L1.4 7.7l6.1-.6Z" fill="#e9b52c" stroke="#7a5410" strokeWidth="1.2" />,
    mythical: <path d="m10 1.5 2.5 5.6 6.1.6-4.6 4.1 1.3 6-5.3-3.1-5.3 3.1 1.3-6L1.4 7.7l6.1-.6Z" fill="url(#fusion-rainbow)" stroke="#4b3a6b" strokeWidth="1.1" />,
  };
  return <svg width={size} height={size} viewBox="0 0 20 20" className="rarity-svg" aria-hidden="true">
    <defs><linearGradient id="fusion-rainbow"><stop stopColor="#e5484d" /><stop offset=".24" stopColor="#f2a33a" /><stop offset=".48" stopColor="#f0d43a" /><stop offset=".68" stopColor="#3fb36b" /><stop offset=".84" stopColor="#3a7be0" /><stop offset="1" stopColor="#8a4fd8" /></linearGradient></defs>
    {shape[rarity]}
  </svg>;
}

function ElementPills({ element, secondary, small = false }: { element: ElementType; secondary?: ElementType | null; small?: boolean }) {
  const els = [element, secondary].filter((value): value is ElementType => Boolean(value));
  return <span className="el-pills" aria-label={`Elements: ${els.join(' and ')}`}>
    {els.map((el) => <span key={el} className={`pill ${el.toLowerCase()} ${small ? 'sm' : ''}`}><ElementIcon element={el} size={small ? 9 : 11} />{el}</span>)}
  </span>;
}

function CardTraits({ card }: { card: Card }) {
  return <span className="card-traits"><RarityBadge rarity={card.rarity} compact /><ElementPills element={card.element} secondary={card.secondary_element} small /></span>;
}

function SpecimenArt({ card }: { card?: Card }) {
  if (!card) return <span className="row-sub">Lineage</span>;
  const hue = card.element === 'Air' ? '#648b7b' : card.element === 'Water' ? '#367f89' : '#7b7650';
  return <svg className="specimen-art" viewBox="0 0 180 160" role="img" aria-label={`Field sketch of ${card.species}`}>
    <ellipse cx="90" cy="138" rx="56" ry="7" fill="#213c2b" opacity=".14" />
    <circle cx="34" cy="37" r="3" fill="#fff" opacity=".7" /><circle cx="148" cy="46" r="2" fill="#fff" opacity=".7" />
    {card.species === 'Heron' ? <>
      <path d="M83 112c-3-27 3-44 15-55l9-22 8 3-8 25c14 12 20 27 16 48z" fill={hue} />
      <path d="M106 40q16-14 25-3l-15 8" fill={hue} /><path d="m129 36 21 5-20 4" fill="#c78b42" />
      <path d="M91 111v23m22-23v23" stroke="#775b37" strokeWidth="4" strokeLinecap="round" />
      <path d="M88 73q-27 0-37 24 23-6 43 1" fill="#9abbb0" />
    </> : <>
      <ellipse cx="88" cy="94" rx="43" ry="29" fill={hue} />
      <circle cx="123" cy="77" r="20" fill={hue} />
      {card.species === 'Hare' && <><path d="M116 61Q105 16 120 18q14 3 11 46m2 1q10-38 19-30 8 7-4 39" fill={hue} /><circle cx="129" cy="73" r="2.5" fill="#f8f4df" /></>}
      {card.species === 'Otter' && <><path d="M48 91q-28-24-27 1 7 20 37 9" fill="#e6b080" /><ellipse cx="136" cy="81" rx="5" ry="3" fill="#2b3730" /><path d="M121 94q8 7 17 0" stroke="#f5d6ba" fill="none" strokeWidth="3" /></>}
      {card.species === 'Tortoise' && <><path d="M54 84q30-47 70 0v20H54z" fill="#82935d" stroke="#536441" strokeWidth="4" /><path d="M69 76l17 20 20-21m-20 21v11" stroke="#bdc78c" strokeWidth="2" fill="none" /></>}
      <circle cx="130" cy="73" r="2.8" fill="#22372d" />
    </>}
  </svg>;
}

function PreviewSpecimen({ card }: { card?: Card }) {
  return <div className="specimen-slot">
    <div className={`creature-art ${card?.element.toLowerCase() || ''}`} style={{ height: 105, borderRadius: 15 }}>
      <SpecimenArt card={card} />
    </div>
    <div className="row-title" style={{ marginTop: 8 }}>{card?.name || 'Choose one'}</div>
    {card ? <div style={{ marginTop: 4 }}><CardTraits card={card} /></div> : <div className="row-sub">Lineage</div>}
  </div>;
}

function automaticFusionDetails(ingredients: Card[]): { name: string; power: number; element: ElementType; secondaryElement: ElementType | '' } {
  const words = ingredients.map((card) => card.name.replace(/[^a-zA-Z ]/g, '').trim().split(/\s+/).pop() || 'Beast');
  const blend = words.map((word, index) => index === 0 ? word.slice(0, Math.max(2, Math.ceil(word.length / 2))) : word.slice(Math.floor(word.length / 2)).toLowerCase()).join('');
  const name = `${TITLES[Math.floor(Math.random() * TITLES.length)]} ${blend}`.slice(0, 32);
  const power = Math.floor(Math.random() * 11);
  const available = [...new Set(ingredients.flatMap((card) => [card.element, card.secondary_element].filter(Boolean)))] as ElementType[];
  const pool = ingredients.filter((card) => card.rarity === 'mythical').length >= 2
    ? [...new Set(ingredients.map((card) => card.element))]
    : available;
  return { name, power, element: pool[Math.floor(Math.random() * pool.length)] ?? 'Air', secondaryElement: pool.length > 1 ? pool[1] : '' };
}

export function Current() {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [third, setThird] = useState('');
  const [name, setName] = useState('');
  const [fusedElement, setFusedElement] = useState<ElementType>('Air');
  const [secondElement, setSecondElement] = useState<ElementType | ''>('');
  const [power, setPower] = useState(0);
  const [artPreview, setArtPreview] = useState<string | null>(null);
  const [artError, setArtError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'success' | 'error'>('success');
  const [cells, setCells] = useState(2);
  const ingredients = useMemo(() => [first, second, third].filter(Boolean).map((id) => CARDS.find((card) => card.id === id)).filter((card): card is Card => Boolean(card)), [first, second, third]);
  const topRarity = ingredients.reduce<Rarity>((best, card) => RARITIES.indexOf(rarityName(card.rarity)) > RARITIES.indexOf(best) ? rarityName(card.rarity) : best, 'common');
  const shortSel = ingredients.find((card) => card.copies < 2);
  const options = (current: string) => CARDS.filter((card) => card.id === current || ![first, second, third].includes(card.id));
  const optionLabel = (card: Card) => `${card.name} · ${card.element}${card.secondary_element ? `/${card.secondary_element}` : ''} · ${RARITY_LABEL[card.rarity]} · ${card.power} Power · ${card.copies} owned, ${Math.max(0, card.copies - 1)} spare${card.copies < 2 ? ' (needs 2)' : ''}`;

  useEffect(() => () => { if (artPreview) URL.revokeObjectURL(artPreview); }, [artPreview]);
  const selectArt = (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setArtError('Choose a PNG, JPEG, or WebP image.'); return; }
    if (file.size > 8 * 1024 * 1024) { setArtError('Image must be 8 MB or smaller.'); return; }
    setArtError('');
    if (artPreview) URL.revokeObjectURL(artPreview);
    setArtPreview(URL.createObjectURL(file));
  };
  const autoFill = () => {
    if (ingredients.length < 2) return;
    const details = automaticFusionDetails(ingredients);
    setName(details.name);
    setPower(details.power);
    setFusedElement(details.element);
    setSecondElement(details.secondaryElement === details.element ? '' : details.secondaryElement);
    setNotice('');
  };
  const createFusion = () => {
    if (ingredients.length < 2 || ingredients.length > 3 || !name.trim() || !cells || shortSel) return;
    setCells((value) => value - 1);
    setNotice(`${name.trim()} has entered your collection. This sandbox preview keeps changes local.`);
    setNoticeTone('success');
  };

  return <main className="fusion-preview">
    <div className="page-wrap">
      <div className="page-heading"><div>
        <div className="eyebrow">Workshop · new lineages</div>
        <h1>Fusion lab</h1>
        <p className="subhead">Choose two creatures or discover a special three-element recipe. Name the new form, set its element and Power, and give it its own original artwork.</p>
      </div></div>
      <div className="grid fusion-layout">
        <section className="panel">
          <div className="eyebrow">Choose the ingredients</div>
          <h2 style={{ margin: '9px 0 18px' }}>Which traits will meet?</h2>
          <label className="field"><span>First creature</span><select className="select" value={first} onChange={(event) => setFirst(event.target.value)}><option value="">Choose from your collection</option>{options(first).map((card) => <option key={card.id} value={card.id}>{optionLabel(card)}</option>)}</select></label>
          <div style={{ display: 'grid', placeItems: 'center', margin: '6px 0 15px', color: '#6b806e' }}><Plus size={18} /></div>
          <label className="field"><span>Second creature</span><select className="select" value={second} onChange={(event) => setSecond(event.target.value)}><option value="">Choose a different creature</option>{options(second).map((card) => <option key={card.id} value={card.id}>{optionLabel(card)}</option>)}</select></label>
          <label className="field"><span>Optional third creature · special recipe</span><select className="select" value={third} onChange={(event) => setThird(event.target.value)}><option value="">Two-creature fusion</option>{options(third).map((card) => <option key={card.id} value={card.id}>{optionLabel(card)}</option>)}</select></label>
          {shortSel && <div className="notice error">{shortSel.name} has no spare copy. You need at least 2 copies so your last one stays in your collection.</div>}
          {third && <div className="notice">Three Mythic ingredients with distinct primary elements create a triple-element Mythic fusion. Two or more Mythic ingredients with only Earth and Water create a dual-element Mythic fusion. Fewer than two Mythic ingredients cannot create Mythic rarity.</div>}
          <button type="button" className="btn secondary" style={{ width: '100%', marginBottom: 12 }} disabled={ingredients.length < 2} onClick={autoFill}><Sparkles size={16} />Auto-fill name, Power &amp; elements</button>
          <p className="row-sub">Generate details from your ingredients, then edit anything you like before creating.</p>
          <label className="field"><span>Name this fusion</span><input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="A name for the new lineage" maxLength={32} /></label>
          <label className="field"><span>Choose an element</span><select className="select" value={fusedElement} onChange={(event) => { const value = event.target.value as ElementType; setFusedElement(value); if (secondElement === value) setSecondElement(''); }}>{ELEMENTS.map((element) => <option key={element}>{element}</option>)}</select></label>
          <label className="field"><span>Optional second element</span><select className="select" value={secondElement} onChange={(event) => setSecondElement(event.target.value as ElementType | '')}><option value="">None · single element</option>{ELEMENTS.filter((element) => element !== fusedElement).map((element) => <option key={element} value={element}>{element}</option>)}</select></label>
          <p className="row-sub" style={{ marginTop: -4 }}>A dual-element card matches either biome but still earns only one biome point per turn.</p>
          <label className="field"><span>Assign Power · {power} of 10</span><input className="range" type="range" min="0" max="10" step="1" value={power} onChange={(event) => setPower(Number(event.target.value))} aria-label="Assign fusion Power" /></label>
          <div className="deck-row"><button className="btn secondary" onClick={() => setPower(Math.floor(Math.random() * 11))}>Random Power</button><span className="row-sub">0 is a valid Power value.</span></div>
          <label className="field"><span>Fusion artwork · PNG, JPEG, or WebP · up to 8 MB</span><input className="input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => selectArt(event.target.files?.[0])} /></label>
          {artError && <div className="notice error" role="alert">{artError}</div>}
          {artPreview && <div className={`creature-art ${fusedElement.toLowerCase()} fusion-art-preview`}><img src={artPreview} alt="Fusion artwork preview" style={{ height: '100%', width: '100%', objectFit: 'cover' }} /></div>}
          <button className="btn" style={{ width: '100%' }} disabled={ingredients.length < 2 || !name.trim() || !cells || Boolean(shortSel)} onClick={createFusion}>{cells === 0 ? 'No Fusion Cells' : `Create fusion · 1 cell + ${Math.max(2, ingredients.length)} copies`}<Sparkles size={16} /></button>
          {notice && <div className={`notice ${noticeTone}`} role="status" style={{ marginTop: 12 }}>{notice}</div>}
          <div className="deck-row" style={{ alignItems: 'flex-start' }}><Sparkles size={15} /><span className="row-main"><span className="row-title">Fusion Cells: {cells}</span><span className="row-sub" style={{ display: 'block' }}>{cells === 0 ? 'Each fusion costs 1 cell. Earn them by chance: a care level claim can roll a cell (see the odds guide), and crates can drop one.' : 'Each fusion costs 1 Fusion Cell, debited by the server.'}</span></span></div>
          <p className="row-sub" style={{ marginTop: 12 }}>Fusion consumes 1 spare copy of each ingredient plus 1 Fusion Cell. Your last copy, its art, care level and stickers always stay. Saved decks that used those duplicates may need repair.</p>
        </section>
        <section className="soft-panel">
          <div className="eyebrow">Specimen preview · {ingredients.length || 0}/3 ingredients</div>
          <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 9, alignItems: 'center' }}>
            <PreviewSpecimen card={ingredients[0]} />
            <span style={{ font: '700 19px var(--app-font-serif)', color: '#68856f' }}>+</span>
            <PreviewSpecimen card={ingredients[1]} />
          </div>
          {ingredients[2] && <div style={{ marginTop: 14 }}><PreviewSpecimen card={ingredients[2]} /></div>}
          <div style={{ margin: '24px 0 8px', borderTop: '1px solid #c9d4c3', paddingTop: 16 }}>
            <div className="eyebrow">Emerging lineage</div>
            <h2 style={{ margin: '7px 0' }}>{name || 'Unnamed fusion'}</h2>
            <div className="card-meta"><RarityBadge rarity={topRarity} /><ElementPills element={fusedElement} secondary={secondElement || null} /><strong>Power {power}/10</strong></div>
            <div className="row-sub" style={{ marginTop: 8 }}>Rarity inherits the highest ingredient and is cosmetic only; the server confirms it.</div>
          </div>
        </section>
      </div>
    </div>
  </main>;
}
