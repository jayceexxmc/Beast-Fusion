import type { CSSProperties } from 'react';

const lanes = [
  { title: 'Elemental Nexus', accent: '#34d4c3', factor: 'AIR' },
  { title: 'Earth +2', accent: '#e2b277', factor: 'EARTH' },
  { title: 'Only 5 Turns', accent: '#86a9ff', factor: 'WATER' },
];

const colors = ['', 'is-blue', 'is-purple'];

function PreviewCard({
  name,
  power,
  color = '',
  field = false,
}: {
  name: string;
  power: number;
  color?: string;
  field?: boolean;
}) {
  return (
    <div className={`match-preview-card${field ? ' is-field' : ''}`}>
      <div className={`match-preview-art ${color}`} />
      <div className="match-preview-copy">
        {field ? <small>{name}</small> : <span>{name}</span>}
        <b>{power}</b>
      </div>
    </div>
  );
}

function Lane({ title, accent, factor, index }: (typeof lanes)[number] & { index: number }) {
  const ownCards = index === 1 ? [0, 1] : index === 0 ? [0] : [];
  const enemyCards = index === 1 ? [1, 2] : index === 0 ? [0] : [];

  return (
    <article className={`complex-battle-lane lane-${index === 1 ? 'middle' : 'side'}`} style={{ '--lane-accent': accent } as CSSProperties}>
      <div className="complex-battle-lane-heading">
        <div className="complex-battle-lane-title">
          <h2 className="match-preview-lane-title">{title}</h2>
          <span className="complex-battle-info" aria-hidden="true">i</span>
        </div>
      </div>
      <section className="complex-battle-side opponent" aria-label="Opponent cards">
        <div className="complex-battle-slot-grid">
          {Array.from({ length: 4 }, (_, slot) => (
            <div className={`complex-battle-slot ${enemyCards.includes(slot) ? 'is-occupied' : 'is-open'}`} key={`enemy-${slot}`}>
              {enemyCards.includes(slot) && <div className="complex-slot-card match-preview-slot-card">
                <PreviewCard name={slot === 1 ? 'Traveler' : 'Tithe'} power={slot === 1 ? 16 : 8} color={colors[slot % colors.length]} field />
              </div>}
              {!enemyCards.includes(slot) && <span>+</span>}
            </div>
          ))}
        </div>
      </section>
      <div className="complex-battle-score-strip match-preview-score"><span>OPP <b>{index === 1 ? 85 : 18}</b></span><strong>{factor}</strong><span>YOU <b>{index === 1 ? 61 : 18}</b></span></div>
      <section className="complex-battle-side mine" aria-label="Your cards">
        <div className="complex-battle-slot-grid">
          {Array.from({ length: 4 }, (_, slot) => (
            <div className={`complex-battle-slot ${ownCards.includes(slot) ? 'is-occupied' : 'is-open'}`} key={`mine-${slot}`}>
              {ownCards.includes(slot) && <div className="complex-slot-card match-preview-slot-card">
                <PreviewCard name={slot === 0 ? 'Herd' : 'Pack'} power={slot === 0 ? 19 : 5} color={colors[(slot + 1) % colors.length]} field />
              </div>}
              {!ownCards.includes(slot) && <span>+</span>}
            </div>
          ))}
        </div>
      </section>
      <div className="complex-battle-score-strip match-preview-score"><span>OPP <b>0</b></span><strong>1/2</strong><span>YOU <b>{index === 1 ? 61 : 0}</b></span></div>
    </article>
  );
}

export function MatchLayout({ compact = false }: { compact?: boolean }) {
  return (
    <main className="complex-match is-immersive">
      <div className={`complex-match-room${compact ? ' is-compact-preview' : ''}`}>
        <header className="complex-battle-topbar">
          <div className="complex-battle-opponent">
            <span className="match-preview-icon">TT</span>
            <div className="match-preview-header-copy"><span>Reveals 2nd</span><strong>Talon T.</strong><span>Terror</span></div>
          </div>
          <div className="complex-battle-turn">Turn 4 / 5</div>
          <div className="complex-battle-top-actions">
            <span className="match-preview-icon">LOG</span>
            <span className="match-preview-icon">⚑</span>
          </div>
        </header>

        <div className="complex-lanes complex-battle-lanes">
          {lanes.map((lane, index) => <Lane key={lane.title} {...lane} index={index} />)}
        </div>

        <section className="panel complex-turn-status complex-battle-dock has-opponent-ability">
          <div className="complex-hand-cards complex-battle-hand" aria-label="Your hand">
            {[
              { name: 'Sloughi', power: 3 },
              { name: 'Arthropleura', power: 15 },
              { name: 'Finspot Eviota', power: 8 },
              { name: 'Cane Corso', power: 10 },
            ].map((card, index) => (
              <div className="complex-hand-card complex-battle-hand-card" key={card.name}>
                <PreviewCard {...card} color={colors[index % colors.length]} />
              </div>
            ))}
          </div>
          <div className="complex-battle-hand-meter" aria-hidden="true"><span /></div>
          <div className="complex-battle-dock-footer">
            <div className="complex-battle-ability-info">
              <div className="complex-battle-selected is-opponent-ability">
                <strong>Cane Corso</strong>
                <span className="complex-opponent-ability-name">Ability · Intimidate</span>
                <span className="complex-battle-description">When revealed, the highest-Power enemy card in this lane loses 2–4 Power, or 2–6 if this card is Mythical.</span>
              </div>
            </div>
            <div className="complex-battle-actionbar">
              <button type="button" className="btn complex-end-turn"><span aria-hidden="true">➜</span> End Turn</button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
