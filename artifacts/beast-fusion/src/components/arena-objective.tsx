import { ArrowDown, ArrowUp, Dices, Crown, Layers, Leaf } from 'lucide-react';
import type { Challenge, ElementType } from '@/lib/beast-db';
import './arena-objective.css';

/** Compact, stacked, labeled turn objectives shared by solo and online arenas. */
export function ArenaObjective({ challenge, multiplier = 1, heading }: { challenge: Challenge; multiplier?: number; heading: string }) {
  const pts = Math.max(1, Number(multiplier) || 1);
  const double = pts === 2;
  const els: ElementType[] = challenge.biomes?.length ? challenge.biomes : [challenge.biome];
  const plus = `+${pts}`;
  const power = challenge.rank === 'Range'
    ? { icon: <Dices size={12} />, label: 'Exact power', text: (challenge.powers ?? []).join(' / ') || '-', note: `${plus} if power matches` }
    : challenge.rank === 'Lowest'
      ? { icon: <ArrowDown size={12} />, label: 'Lowest power', text: 'Lowest wins', note: `${plus} each, ties all score` }
      : { icon: <ArrowUp size={12} />, label: 'Highest power', text: 'Highest wins', note: `${plus} each, ties all score` };
  return <div className={`aobj ${double ? 'x2' : ''}`} data-testid="text-objective" aria-label={`${heading} objectives`}>
    <div className="aobj-head">
      <span className="aobj-k">{heading}</span>
      {double && <span className="aobj-x2" data-testid="badge-final-turn-double" title="Every scoring objective awards double points">Final turn · 2x points</span>}
    </div>
    <ul className="aobj-rows">
      <li className="aobj-row el">
        <span className="aobj-lab"><Leaf size={12} />Elements</span>
        <span className="aobj-val">{els.map((e) => <i key={e} className={`aobj-el ${e.toLowerCase()}`}>{e}</i>)}</span>
        <span className="aobj-pts">+{pts * 2} per element hit</span>
      </li>
      <li className="aobj-row pow">
        <span className="aobj-lab">{power.icon}{power.label}</span>
        <span className="aobj-val"><b>{power.text}</b></span>
        <span className="aobj-pts">{power.note}</span>
      </li>
      {challenge.ranked && <li className="aobj-row cat">
        <span className="aobj-lab"><Layers size={12} />Category</span>
        <span className="aobj-val"><b>{challenge.category === 'Fusion' ? 'Fusion' : 'Non-fusion'}</b></span>
        <span className="aobj-pts">{plus} if qualifying</span>
      </li>}
      <li className="aobj-row myth">
        <span className="aobj-lab"><Crown size={12} />Mythic bonus</span>
        <span className="aobj-val"><b>Mythic card</b></span>
        <span className="aobj-pts">{plus} always</span>
      </li>
    </ul>
  </div>;
}
