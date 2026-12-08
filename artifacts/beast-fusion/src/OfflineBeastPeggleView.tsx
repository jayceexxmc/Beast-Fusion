import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { BeastPegglePeg, BeastPegglePowerUp } from '@workspace/api-client-react';
import { ArrowUpRight, Check, Crosshair, Gauge, Medal, Sparkles, Target, Trophy } from 'lucide-react';
import { GAME_BIOME_ART } from '@/lib/game-biome-art';
import { getBeastPeggleBackgroundMarks, type BeastPeggleBackground } from './lib/beast-peggle-backgrounds';
import { getPathDurationMs } from './lib/beast-peggle-motion';
import { shouldReduceMotion } from './lib/motion-preference';
import './offline-beast-peggle-view.css';

export type PowerUp = BeastPegglePowerUp;
export type Point = { x: number; y: number };
export type BeastPeggleLevelView = {
  id: string;
  level_number: number;
  streak: number;
  run_score: number;
  score: number;
  balls_remaining: number;
  max_balls: number;
  orange_remaining: number;
  orange_total: number;
  powerup_type: PowerUp;
  powerup_charges: number;
  powerup_skip_shots: 0 | 1;
  powerup_choice_pending: boolean;
  savior_saves_remaining: number;
  preview_ready: boolean;
  status: 'active' | 'won' | 'lost';
  bucket_phase: number;
  pegs: BeastPegglePeg[];
  card_target: null | { name: string; rarity: string; element: string };
  rainbow_reward: unknown | null;
  receipt: null | { coins: number; account_xp: number; streak_bonus: number; streak: number };
};
export type OfflineBeastPeggleState = {
  level: BeastPeggleLevelView | null;
  best_streak: number;
  total_wins: number;
  weekly_best_score: number | null;
  weekly_board: { name: string; score: number; simulated: boolean; position: number }[];
};
export type ShotHit = {
  peg_id: number;
  kind: BeastPegglePeg['kind'];
  x: number;
  y: number;
  points: number;
  path_index: number;
  path_distance: number;
  delay: number;
};
export type OfflineBeastPeggleViewProps = {
  state: OfflineBeastPeggleState;
  scene: BeastPeggleBackground;
  angle: number;
  selectedPowerup: PowerUp;
  busy: boolean;
  error: string;
  lastShotNote: string;
  previewPath: Point[] | null;
  shotPaths: Point[][];
  shotHits: ShotHit[];
  celebration: 'congratulations' | 'board-cleared' | null;
  darkAim: boolean;
  onAimChange: (angle: number) => void;
  onFire: () => void;
  onPreview: () => void;
  onStart: (action: 'play' | 'play_again' | 'new_puzzle' | 'continue') => void;
  onSelectPowerup: (power: PowerUp) => void;
  onConfirmPowerup: (skipShots: 0 | 1) => void;
  onToggleAimContrast: () => void;
  onRetryRewards: () => void;
};

const POWERUPS: { id: PowerUp; name: string; detail: string; mark: string }[] = [
  { id: 'marker', name: 'Marker', detail: 'Trace the next ball path.', mark: 'M' },
  { id: 'cannon', name: 'Cannon', detail: 'Break reinforced bricks.', mark: 'C' },
  { id: 'acidifier', name: 'Acidifier', detail: 'Splash nearby pegs.', mark: 'A' },
  { id: 'shotgun', name: 'Shotgun', detail: 'Send three balls at once.', mark: 'S' },
  { id: 'savior', name: 'Savior', detail: 'Protect upcoming balls.', mark: 'S+' },
];
const number = (value: number) => value.toLocaleString();

function Peg({ peg, hit }: { peg: BeastPegglePeg; hit?: ShotHit }) {
  if (peg.cleared) return null;
  const isBrick = peg.shape === 'brick';
  const width = peg.width ?? 52;
  const radius = peg.kind === 'orange' ? 19 : 14;
  return (
    <g transform={`translate(${peg.x} ${peg.y}) rotate(${peg.rotation ?? 0})`} className={`obp-peg obp-peg-${peg.kind}${peg.unbreakable ? ' is-reinforced' : ''}`}>
      {isBrick ? (
        <>
          <rect x={-width / 2 - 7} y="-22" width={width + 14} height="44" rx="11" className="obp-peg-halo" />
          <rect x={-width / 2} y="-16" width={width} height="32" rx="7" className="obp-peg-base" />
          <rect x={-width / 2} y="-16" width={width} height="32" rx="7" className="obp-peg-outline" />
          {peg.unbreakable && <path d={`M${-width / 2 + 9} 10l18 -20 M${-width / 2 + 34} 10l18 -20`} className="obp-brick-mark" />}
        </>
      ) : (
        <>
          <circle r={radius + 11} className="obp-peg-halo" />
          <circle cy="4" r={radius + 2} className="obp-peg-shadow" />
          <circle r={radius} className="obp-peg-base" />
          <circle r={radius + 4} className="obp-peg-outline" />
          <circle cx="-4" cy="-5" r="3" className="obp-peg-glint" />
        </>
      )}
      {peg.kind === 'green' && <path d="M-5 0h10M0-5v10" className="obp-mark" />}
      {peg.kind === 'card' && <path d="M-4-6h8v12h-8zM-2-2h4M-2 1h4" className="obp-card-mark" />}
      {peg.kind === 'rainbow' && <path d="M0-8l2.5 5.5L8 0 2.5 2.5 0 8-2.5 2.5-8 0l5.5-2.5z" className="obp-rainbow-mark" />}
      {hit && <g className="obp-hit-label" style={{ animationDelay: `${hit.delay}ms` }}>
        <circle r="24" />
        <text y="-30" textAnchor="middle">{hit.points ? `+${number(hit.points)}` : 'HIT'}</text>
      </g>}
    </g>
  );
}

function SceneMarks({ scene }: { scene: BeastPeggleBackground }) {
  return <>{getBeastPeggleBackgroundMarks(scene).map((mark, index) => {
    if (mark.type === 'path') return <path key={index} d={mark.d} fill={mark.fill} opacity={mark.opacity} stroke={mark.stroke} strokeWidth={mark.strokeWidth} />;
    if (mark.type === 'circle') return <circle key={index} cx={mark.cx} cy={mark.cy} r={mark.r} fill={mark.fill} opacity={mark.opacity} />;
    return <ellipse key={index} cx={mark.cx} cy={mark.cy} rx={mark.rx} ry={mark.ry} fill={mark.fill} opacity={mark.opacity} />;
  })}</>;
}

export function OfflineBeastPeggleView({
  state, scene, angle, selectedPowerup, busy, error, lastShotNote, previewPath,
  shotPaths, shotHits, celebration, darkAim, onAimChange, onFire, onPreview,
  onStart, onSelectPowerup, onConfirmPowerup, onToggleAimContrast, onRetryRewards,
}: OfflineBeastPeggleViewProps) {
  const level = state.level;
  const [skipShots, setSkipShots] = useState<0 | 1>(level?.powerup_skip_shots ?? 0);
  useEffect(() => {
    setSkipShots(level?.powerup_skip_shots ?? 0);
  }, [level?.id, level?.powerup_skip_shots, level?.powerup_choice_pending]);
  const angleText = `${angle > 0 ? '+' : ''}${angle.toFixed(2)} rad`;
  const canAim = !!level && level.status === 'active' && !busy && !level.powerup_choice_pending;
  const launchX = 500 + Math.sin(angle) * 940;
  const launchY = 112 + Math.cos(angle) * 940;
  const hitMap = new Map(shotHits.map((hit) => [hit.peg_id, hit]));
  const reducedMotion = shouldReduceMotion();
  const pathDuration = (path: Point[], pathIndex: number) => {
    const finalOrange = [...shotHits].reverse().find((hit) => hit.kind === 'orange' && hit.path_index === pathIndex);
    const slowRange = finalOrange
      ? { start: Math.max(0, finalOrange.path_distance - 240), end: finalOrange.path_distance }
      : undefined;
    return Math.max(1, getPathDurationMs(path, slowRange));
  };
  const startAction = level ? (level.status === 'won' ? 'continue' : 'play_again') : 'play';
  const startLabel = level ? (level.status === 'won' ? 'Continue run' : 'Play again') : 'Start local run';

  const pointFromEvent = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * 1000, y: ((event.clientY - rect.top) / rect.height) * 1500 };
  };
  const aimFromEvent = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!canAim) return;
    const point = pointFromEvent(event);
    onAimChange(Math.max(-1.2, Math.min(1.2, Math.atan2(point.x - 500, Math.max(1, point.y - 112)))));
  };
  const pathData = (points: Point[]) => points.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`).join(' ');

  return (
    <main className="offline-beast-peggle" data-testid="panel-offline-beast-peggle">
      <header className="obp-heading">
        <div>
          <p className="obp-eyebrow"><span className="obp-live-dot" /> LOCAL ARCADE · NO CONNECTION NEEDED</p>
          <h1>Beast <em>Peggle</em></h1>
          <p className="obp-subtitle">One clean shot can change the whole run.</p>
        </div>
        <div className="obp-record-badge"><Medal size={17} /><span>BEST STREAK<strong data-testid="value-best-streak">{state.best_streak}</strong></span></div>
      </header>

      <div className="obp-layout">
        <section className="obp-machine" aria-label="Beast Peggle local game">
          <div className="obp-machine-top">
            <div className="obp-score-wrap">
              <span className="obp-kicker">{level ? `BOARD ${level.level_number}` : 'READY TO PLAY'} <i /> {scene.name}</span>
              <strong className="obp-score" data-testid="value-level-score">{number(level?.score ?? 0)}</strong>
              <span className="obp-score-caption">LEVEL SCORE</span>
            </div>
            {level && <div className="obp-balls" aria-label={`${level.balls_remaining} balls remaining`}>
              <span>BALLS</span>
              <div>{Array.from({ length: Math.min(level.max_balls, 8) }, (_, index) => <i key={index} className={index < level.balls_remaining ? 'is-ready' : ''} />)}</div>
              <strong data-testid="value-balls-remaining">{level.balls_remaining}<small> / {level.max_balls}</small></strong>
            </div>}
          </div>

          <div className="obp-power-strip">
            <div className="obp-power-title"><Sparkles size={15} /><span>{level?.status === 'active' ? 'CHARGED POWER-UP' : 'PICK YOUR POWER-UP'}</span></div>
            {level?.status === 'active' ? (
              <div className="obp-active-charge"><strong>{POWERUPS.find((power) => power.id === level.powerup_type)?.name ?? 'Marker'}</strong><span data-testid="value-powerup-charge">{level.powerup_charges} charge{level.powerup_charges === 1 ? '' : 's'} · {level.savior_saves_remaining} saves</span></div>
            ) : <div className="obp-power-options" role="group" aria-label="Choose a starting power-up">
              {POWERUPS.map((power) => <button key={power.id} type="button" className={`obp-power-pick${selectedPowerup === power.id ? ' is-selected' : ''}`} aria-pressed={selectedPowerup === power.id} disabled={busy} onClick={() => onSelectPowerup(power.id)} data-testid={`button-offline-powerup-${power.id}`}>
                <b>{power.mark}</b><span>{power.name}</span>
              </button>)}
            </div>}
          </div>

          <div className="obp-board-shell">
            <div className="obp-board-rim">
              <svg className={`obp-board${darkAim ? ' is-dark-aim' : ''}`} viewBox="0 0 1000 1500" role="img"
                aria-label={`Peg board in ${scene.name}. Touch and drag to aim; use the launch button below to fire.`}
                data-testid="board-offline-beast-peggle"
                onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); aimFromEvent(event); }}
                onPointerMove={(event) => { if (event.buttons || event.pointerType === 'touch') aimFromEvent(event); }}
                onPointerUp={aimFromEvent}
                style={{ touchAction: 'none' }}>
                <defs>
                  <linearGradient id="obp-sky" x1="0" y1="0" x2="0" y2="1"><stop stopColor={scene.skyTop} /><stop offset=".6" stopColor={scene.skyMiddle} /><stop offset="1" stopColor={scene.skyBottom} /></linearGradient>
                  <linearGradient id="obp-rainbow" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ff7b73" /><stop offset=".25" stopColor="#ffc56c" /><stop offset=".5" stopColor="#a9e779" /><stop offset=".75" stopColor="#78d9e8" /><stop offset="1" stopColor="#c99af1" /></linearGradient>
                  <clipPath id="obp-clip"><rect width="1000" height="1500" rx="38" /></clipPath>
                </defs>
                <g clipPath="url(#obp-clip)">
                  <rect width="1000" height="1500" fill="url(#obp-sky)" />
                  <image href={GAME_BIOME_ART[scene.biomeId]} width="1000" height="1500" preserveAspectRatio="xMidYMid slice" opacity=".72" />
                  <SceneMarks scene={scene} />
                  <path className="obp-board-vignette" d="M0 0h1000v1500H0z" />
                  <path className="obp-rail" d="M30 190V1372M970 190V1372" />
                  {Array.from({ length: 14 }, (_, i) => <g key={i}><circle cx="30" cy={218 + i * 82} r="5" className="obp-rail-light" /><circle cx="970" cy={218 + i * 82} r="5" className="obp-rail-light" /></g>)}
                  {canAim && <><path d={`M500 112L${launchX} ${launchY}`} className="obp-aim-guide" /><path d={`M${launchX - Math.sin(angle + .19) * 28} ${launchY - Math.cos(angle + .19) * 28}L${launchX} ${launchY}L${launchX - Math.sin(angle - .19) * 28} ${launchY - Math.cos(angle - .19) * 28}`} className="obp-aim-arrow" /></>}
                  <circle cx="500" cy="112" r="38" className="obp-launch-halo" /><circle cx="500" cy="112" r="23" className="obp-launcher" /><circle cx="500" cy="112" r="9" className="obp-launch-core" />
                  {level?.pegs.map((peg) => <Peg key={peg.id} peg={peg} hit={hitMap.get(peg.id)} />)}
                  {(previewPath ? [previewPath] : []).map((path, index) => <path key={`preview-${index}`} d={pathData(path)} className="obp-shot-path is-preview" />)}
                  {shotPaths.map((path, index) => <g key={`flight-${index}`}><path d={pathData(path)} className="obp-shot-path" /><circle cx={path[0]?.x ?? 500} cy={path[0]?.y ?? 112} r="13" className="obp-flight-ball"><animateMotion dur={`${reducedMotion ? 0.01 : pathDuration(path, index) / 1000}s`} fill="freeze" path={pathData(path)} /></circle></g>)}
                  <path d="M30 1434H970" className="obp-floor" />
                  <g transform={`translate(${500 + Math.sin(level?.bucket_phase ?? 0) * 250} 1435)`} className="obp-bucket"><path d="M-64 -6L-50 22H50L64 -6" /><path d="M-38 4h76" /></g>
                </g>
              </svg>
              {level && level.status !== 'active' && <div className={`obp-board-overlay ${level.status === 'won' ? 'is-won' : ''}`} role="status">
                <span className="obp-overlay-icon">{level.status === 'won' ? <Check size={24} /> : <Target size={23} />}</span>
                <strong>{level.status === 'won' ? 'Board cleared' : 'Run ended'}</strong>
                <span>{level.status === 'won' ? 'Every orange peg is gone.' : `${level.orange_remaining} orange ${level.orange_remaining === 1 ? 'peg remains' : 'pegs remain'}.`}</span>
              </div>}
              {celebration && <div className={`obp-celebration is-${celebration}`} role="status" data-testid="status-offline-celebration">{celebration === 'congratulations' ? 'RUN COMPLETE' : 'BOARD CLEARED'}</div>}
            </div>
          </div>

          {level && <div className="obp-objective-row">
            <div className="obp-objective"><span>ORANGE OBJECTIVE</span><strong data-testid="value-orange-objective">{level.orange_remaining}<small> / {level.orange_total}</small></strong></div>
            <div className="obp-objective-meter" aria-label={`${level.orange_total - level.orange_remaining} of ${level.orange_total} orange pegs cleared`}><i style={{ width: `${level.orange_total ? ((level.orange_total - level.orange_remaining) / level.orange_total) * 100 : 0}%` }} /></div>
            <span className="obp-peg-count">{level.pegs.filter((peg) => !peg.cleared).length} pegs</span>
          </div>}
          <div className="obp-controls">
            <div className="obp-aim-head"><label htmlFor="offline-aim-slider"><Crosshair size={16} /> Aim angle</label><strong data-testid="value-aim-angle">{angleText}</strong></div>
            <input id="offline-aim-slider" type="range" min="-1.2" max="1.2" step="0.01" value={angle} disabled={!canAim} onChange={(event) => onAimChange(Number(event.target.value))} aria-label="Aim launch angle" data-testid="input-offline-aim-angle" />
            <div className="obp-angle-labels"><span>LEFT BANK</span><span>STRAIGHT</span><span>RIGHT BANK</span></div>
            <div className="obp-action-row">
              {level?.preview_ready && <button className="obp-button obp-trace" type="button" onClick={onPreview} disabled={busy || !canAim} data-testid="button-offline-preview">Trace shot</button>}
              {level?.status === 'active' ? <button className="obp-button obp-fire" type="button" onClick={onFire} disabled={busy || level.powerup_choice_pending || level.balls_remaining < 1} data-testid="button-offline-fire"><ArrowUpRight size={18} />{busy ? 'Ball in play' : 'Launch ball'}</button> :
                <>
                  <button className="obp-button obp-start" type="button" onClick={() => onStart(startAction)} disabled={busy} data-testid="button-offline-start">{startLabel}</button>
                  {level && <button className="obp-button obp-trace" type="button" onClick={() => onStart('new_puzzle')} disabled={busy} data-testid="button-offline-new-puzzle">New puzzle</button>}
                </>}
            </div>
            <button className="obp-contrast" type="button" aria-pressed={darkAim} onClick={onToggleAimContrast} data-testid="button-offline-aim-contrast">{darkAim ? 'Switch to light aim line' : 'Switch to dark aim line'}</button>
            {error && <p className="obp-error" role="alert" data-testid="status-offline-error">{error}</p>}
            {error && <button type="button" className="obp-button obp-trace" onClick={onRetryRewards} disabled={busy} data-testid="button-offline-retry-reward">Retry saved action</button>}
            {lastShotNote && <p className="obp-note" role="status" aria-live="polite" data-testid="status-last-shot-note">{lastShotNote}</p>}
            {previewPath && <p className="obp-note is-preview">Path traced. Launch when ready.</p>}
          </div>

          {level?.powerup_choice_pending && shotPaths.length === 0 && <div className="obp-modal-backdrop">
            <section className="obp-choice-dialog" role="dialog" aria-modal="true" aria-labelledby="obp-choice-title" data-testid="dialog-offline-powerup">
              <p className="obp-eyebrow">GREEN PEG CHARGE · {level.powerup_charges} AVAILABLE</p>
              <h2 id="obp-choice-title">Choose your next move</h2>
              <div className="obp-choice-grid" role="group" aria-label="Power-up">
                {POWERUPS.map((power) => <button key={power.id} type="button" className={`obp-choice${selectedPowerup === power.id ? ' is-selected' : ''}`} aria-pressed={selectedPowerup === power.id} onClick={() => onSelectPowerup(power.id)} data-testid={`button-offline-choice-${power.id}`}><b>{power.mark}</b><strong>{power.name}</strong><span>{power.detail}</span></button>)}
              </div>
              <fieldset className="obp-timing">
                <legend>Activate charge</legend>
                {[0, 1].map((value) => <label key={value} className={skipShots === value ? 'is-selected' : ''}><input type="radio" name="offline-power-timing" checked={skipShots === value} onChange={() => setSkipShots(value as 0 | 1)} data-testid={`input-offline-skip-${value}`} /><span><b>{value === 0 ? 'Next shot' : 'Shot after next'}</b><small>{value === 0 ? 'Use it on your next ball.' : 'Take one regular shot first.'}</small></span></label>)}
              </fieldset>
              <button type="button" className="obp-button obp-fire obp-confirm" onClick={() => onConfirmPowerup(skipShots)} disabled={busy} data-testid="button-offline-confirm-powerup"><Check size={18} />Confirm power-up</button>
            </section>
          </div>}
        </section>

        <aside className="obp-rail-panels">
          <section className="obp-side-card obp-run-card">
            <div className="obp-side-heading"><span><Gauge size={17} /></span><div><p className="obp-eyebrow">YOUR RUN</p><strong>Run record</strong></div></div>
            <div className="obp-run-stat-row"><div><small>WIN STREAK</small><strong data-testid="value-current-streak">{level?.streak ?? 0}</strong></div><div><small>RUN SCORE</small><strong data-testid="value-run-score">{number(level?.run_score ?? 0)}</strong></div></div>
            <div className="obp-lifetime"><span>Levels won all-time</span><strong data-testid="value-total-wins">{number(state.total_wins)}</strong></div>
            {state.weekly_best_score !== null && <div className="obp-lifetime"><span>Weekly personal best</span><strong data-testid="value-weekly-best">{number(state.weekly_best_score)}</strong></div>}
          </section>
          <section className="obp-side-card obp-standings">
            <div className="obp-side-heading"><span><Trophy size={17} /></span><div><p className="obp-eyebrow">THIS DEVICE</p><strong>Weekly standings</strong></div></div>
            {state.weekly_board.length ? <ol className="obp-standing-list" data-testid="list-offline-weekly-standings">{state.weekly_board.slice(0, 8).map((entry) => <li key={`${entry.position}-${entry.name}`} className={entry.name === 'You' ? 'is-you' : ''}><span className="obp-rank">{String(entry.position).padStart(2, '0')}</span><span className="obp-player">{entry.name}{entry.simulated && <small>SIM</small>}</span><strong>{number(entry.score)}</strong></li>)}</ol> : <div className="obp-empty-standing" data-testid="empty-offline-weekly-standings"><span>NO LOCAL SCORES YET</span><p>Finish a run to set the first mark for this week.</p></div>}
            <p className="obp-local-note">Standings are saved on this device.</p>
          </section>
          {level?.card_target && <section className="obp-side-card obp-card-target"><div className="obp-side-heading"><span><Target size={17} /></span><div><p className="obp-eyebrow">CARD PEG</p><strong>Featured target</strong></div></div><strong className="obp-card-name" data-testid="value-card-target">{level.card_target.name}</strong><span className="obp-card-meta">{level.card_target.rarity} · {level.card_target.element}</span></section>}
        </aside>
      </div>

      {level?.receipt && <div className="obp-receipt" role="status" data-testid="status-offline-reward"><Sparkles size={17} /><span>Run reward saved locally</span><strong>+{number(level.receipt.coins)} coins · +{number(level.receipt.account_xp)} XP</strong></div>}
    </main>
  );
}
