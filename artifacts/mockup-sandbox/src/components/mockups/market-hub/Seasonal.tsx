import { CheckCircle2, Clock3, Coins, Leaf, ShoppingBag, Sparkles } from 'lucide-react';
import './_group.css';
import './seasonal.css';

type Season = 'winter' | 'spring' | 'summer' | 'fall';

const cards = [
  { rarity: 'common', label: 'Common', name: 'Alashan Ground Squirrel', element: 'Earth', power: 6, owned: true, art: 'squirrel' },
  { rarity: 'uncommon', label: 'Uncommon', name: 'Bar-tailed Godwit', element: 'Air', power: 10, owned: false, art: 'bird' },
  { rarity: 'rare', label: 'Rare', name: 'Breeze Hare', element: 'Air', power: 4, owned: true, art: 'hare' },
  { rarity: 'epic', label: 'Epic', name: 'Moon Heron', element: 'Water', power: 7, owned: false, art: 'heron' },
  { rarity: 'legendary', label: 'Legendary', name: 'Golden Tamarin', element: 'Earth', power: 8, owned: false, art: 'tamarin' },
  { rarity: 'mythical', label: 'Mythic', name: 'Sun-crest Tiger', element: 'Fire', power: 10, owned: true, art: 'tiger', cosmetic: 'cos-border cos-b-opal' },
];
const prices = ['25', '50', '200', '500', '800', '2,000'];
const outlines: Record<string, string> = {
  squirrel: 'M24 72c-8-1-15-7-16-14 0-5 4-9 9-9 4-12 20-18 34-13 10 3 16 12 16 22 0 9-8 15-20 16l-4 10H31l-2-10z',
  bird: 'M15 57c12-3 21-16 35-14 9 1 14 8 24 8-9 6-14 17-29 19-13 2-20-7-30-13z',
  hare: 'M23 67c-5-10-3-22 4-27l-2-21c0-4 4-5 6-1l8 17c4-1 8-1 12 0l8-20c2-4 6-2 5 2l-3 24c8 4 12 13 10 23-3 14-17 19-31 15-7-2-13-6-17-12z',
  heron: 'M29 78c2-14 5-26 13-35l-7-22c-1-4 3-6 5-2l11 19c11 1 17 9 17 18 0 8-5 14-15 17l-2 15H42l-1-13-12 3z',
  tamarin: 'M26 71c-7-9-6-22 2-30-2-13 4-22 11-23 7-1 11 7 10 16 10-3 18 5 18 16 0 14-11 24-26 25-6 0-11-1-15-4z',
  tiger: 'M20 69c-3-12 3-24 15-28 2-12 13-19 25-15 11 3 17 13 14 24 8 8 5 20-3 25-12 8-42 7-51-6z',
};

function Art({ name, element, art }: { name: string; element: string; art: string }) {
  return <div className={`creature-art ${element.toLowerCase()}`}>
    <div className="habitat-halo" aria-hidden="true" />
    <div className="sample-animal" aria-label={`${name} card artwork`}>
      <svg viewBox="0 0 100 100" role="img" aria-hidden="true">
        <ellipse cx="51" cy="83" rx="28" ry="5" fill="#223a3022" />
        <path d={outlines[art]} fill="#587f65" />
        <circle cx="65" cy="51" r="2.2" fill="#1b2b26" />
        <path d="M73 54l12 4-12 4" fill="#c98b4b" />
        <path d="M42 72l-2 14m15-13 2 13" stroke="#79522e" strokeWidth="3" strokeLinecap="round" />
        <path d="M28 53c10 5 19 8 30 7" fill="none" stroke="#d8e4b8" strokeWidth="3" opacity=".65" />
      </svg>
    </div>
  </div>;
}

function MarketSpecimen({ card }: { card: typeof cards[number] }) {
  return <article className={`specimen rarity-${card.rarity} ${card.cosmetic ?? ''}`}>
    <span className="card-rarity-corner"><span className="rarity-badge">{card.label}</span></span>
    <span className="power">{card.power}</span>
    <Art name={card.name} element={card.element} art={card.art} />
    <div className="card-copy">
      <div className="card-name">{card.name}</div>
      <div className="specimen-meta"><span>{card.label}</span><span>{card.element}</span></div>
      <div className="specimen-status">Featured card</div>
    </div>
  </article>;
}

export function Seasonal({ season = 'fall' }: { season?: Season }) {
  const seasonLabel = season.charAt(0).toUpperCase() + season.slice(1);
  return <main className="market-preview seasonal-market" data-season={season}>
    <section className="market-hub panel" aria-labelledby="seasonal-market-hub-title">
      <div className="habitat-canopy" aria-hidden="true"><i /><i /><i /><i /><i /></div>
      <div className="market-heading">
        <div>
          <div className="eyebrow">Free shop · earned coins only</div>
          <h2 id="seasonal-market-hub-title"><ShoppingBag size={22} /> Market Hub</h2>
          <p>One featured card of each rarity is shared by everyone. Each account can buy each rarity once per hour.</p>
        </div>
        <div className="market-refresh">
          <div className="market-time"><Clock3 size={15} /><span>Restocks in 42:18</span></div>
          <span className="market-season-mark"><Leaf size={14} /> {seasonLabel} market</span>
        </div>
      </div>
      <div className="market-prices" aria-label="Market prices">
        {cards.map((card, index) => <span key={card.rarity} className={`market-price market-price-${card.rarity}`}><span className="rarity-badge">{card.label}</span>{card.label} · {prices[index]}</span>)}
      </div>
      <div className="market-balance"><Coins size={16} /><strong>1,440</strong> coins available</div>
      <div className="market-slots">
        {cards.map((card, index) => <article className="market-slot" key={card.rarity}>
          <div className="market-slot-title"><span>{card.label}</span><span className="market-slot-price"><Coins size={14} />{prices[index]}</span></div>
          <MarketSpecimen card={card} />
          <div className={`market-ownership ${card.owned ? 'is-owned' : 'is-new'}`}>
            {card.owned ? <CheckCircle2 size={15} /> : <Sparkles size={15} />}
            <span>{card.owned ? 'You own 1 copy' : 'New to your collection'}</span>
          </div>
          <button type="button" className="market-buy" disabled={card.rarity === 'mythical'}>{card.rarity === 'mythical' ? 'Bought this hour' : `Buy card · ${prices[index]} coins`}</button>
        </article>)}
      </div>
      <p className="market-note">Featured cards rotate at the top of each UTC hour. A purchase adds one copy, including when you already own the card. Card selection follows the catalog’s current visibility and published-art settings.</p>
    </section>
  </main>;
}
