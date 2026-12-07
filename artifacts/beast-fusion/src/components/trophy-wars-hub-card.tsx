import { ArrowUpRight, Swords, Trophy } from 'lucide-react';
import { Link } from 'wouter';
import { MinigameMonthlyLeagueProgress } from '@/components/minigame-monthly-leagues';
import ridgebackPines from '@/assets/trophy-wars-maps/ridgeback-pines.webp';
import northBaseArt from '@/assets/trophy-wars-north-base.webp';
import southBaseArt from '@/assets/trophy-wars-south-base.webp';
import './trophy-wars-hub-card.css';

const borderTrophies = [
  { left: '9%', top: '11%', tone: 'red' },
  { left: '27%', top: '5%', tone: 'blue' },
  { left: '48%', top: '4%', tone: 'purple' },
  { left: '70%', top: '6%', tone: 'green' },
  { left: '89%', top: '12%', tone: 'blue' },
  { left: '8%', top: '78%', tone: 'green' },
  { left: '28%', top: '89%', tone: 'purple' },
  { left: '50%', top: '92%', tone: 'red' },
  { left: '72%', top: '88%', tone: 'blue' },
  { left: '91%', top: '77%', tone: 'green' },
];

export function TrophyWarsHubCard() {
  return (
    <section className="mg-game trophy-wars-hub-card" id="minigame-trophy-wars" data-testid="card-minigame-trophy-wars">
      <div className="trophy-wars-hub-scene" role="img" aria-label="A rotated Forest Realm battle map with red and blue bases and trophies along the edges">
        <div className="trophy-wars-hub-board">
          <img className="trophy-wars-hub-map" src={ridgebackPines} alt="" draggable="false" />
          <img className="trophy-wars-hub-base is-south" src={southBaseArt} alt="" draggable="false" />
          <img className="trophy-wars-hub-base is-north" src={northBaseArt} alt="" draggable="false" />
          <span className="trophy-wars-hub-base-label is-south">SOUTH BASE</span>
          <span className="trophy-wars-hub-base-label is-north">NORTH BASE</span>
          {borderTrophies.map((token, index) => (
            <span
              key={`${token.tone}-${index}`}
              className="trophy-wars-hub-token"
              data-tone={token.tone}
              style={{ left: token.left, top: token.top, animationDelay: `${index * -0.24}s` }}
              aria-hidden="true"
            >
              <Trophy size={15} strokeWidth={2.7} />
            </span>
          ))}
          <span className="trophy-wars-hub-realm">FOREST REALM · RIDGEBACK PINES</span>
          <span className="trophy-wars-hub-count">6 TROPHIES · 2 BASES</span>
        </div>
      </div>

      <div className="trophy-wars-hub-content">
        <div className="trophy-wars-hub-heading">
          <span className="mg-icon"><Trophy size={19} /></span>
          <div>
            <div className="eyebrow">Strategy · Solo + co-op</div>
            <h2>Trophy Wars</h2>
          </div>
        </div>
        <p>Move a six-trophy squad across the Forest Realm. Claim power-ups, break the opposing line, and attack their base.</p>
        <div className="trophy-wars-hub-league">
          <div className="eyebrow"><Trophy size={12} /> Monthly league</div>
          <MinigameMonthlyLeagueProgress game="trophy_wars" />
        </div>
        <p className="row-sub">Solo or friend co-op · separate weekly standings · earn coins, Account XP, and Trophy Wars gems. Gem rewards double on Eastern weekends.</p>
        <div className="mg-actions">
          <Link className="btn trophy-wars-hub-cta" href="/minigames/trophy-wars" data-testid="button-open-trophy-wars">
            <Swords size={15} />Build your team<ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
