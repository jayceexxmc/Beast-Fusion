import { useEffect, useState, type CSSProperties } from 'react';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { RaidArt } from '@/components/raid-art';
import './raid-assault-scene.css';

export type RaidAssaultPet = {
  id: string;
  name: string;
  imagePath: string | null;
  rank: number;
  level?: number;
};

type Attack = { index: number; nonce: number };

export function RaidAssaultScene({
  bossName,
  bossImagePath,
  bossTestId,
  pets,
  testId,
  animate = true,
  className = '',
}: {
  bossName: string;
  bossImagePath: string | null;
  bossTestId?: string;
  pets: RaidAssaultPet[];
  testId?: string;
  animate?: boolean;
  className?: string;
}) {
  const visiblePets = pets.slice(0, 10);
  const [motionReduced, setMotionReduced] = useState(shouldReduceMotion);
  const [attack, setAttack] = useState<Attack | null>(null);
  const [groundPound, setGroundPound] = useState<number | null>(null);

  useEffect(() => {
    const updateMotionPreference = () => setMotionReduced(shouldReduceMotion());
    window.addEventListener('beast-motion-preference-change', updateMotionPreference);
    return () => window.removeEventListener('beast-motion-preference-change', updateMotionPreference);
  }, []);

  useEffect(() => {
    if (motionReduced || !animate || visiblePets.length === 0) {
      setAttack(null);
      setGroundPound(null);
      return;
    }
    let timer = 0;
    let nonce = 0;
    const scheduleAttack = () => {
      nonce += 1;
      if (Math.random() < 0.18) {
        setAttack(null);
        setGroundPound(nonce);
        timer = window.setTimeout(() => {
          setGroundPound(null);
          timer = window.setTimeout(scheduleAttack, 320 + Math.random() * 480);
        }, 1980);
        return;
      }
      const index = Math.floor(Math.random() * visiblePets.length);
      setGroundPound(null);
      setAttack({ index, nonce });
      timer = window.setTimeout(scheduleAttack, 1100 + Math.random() * 1500);
    };
    timer = window.setTimeout(scheduleAttack, 350 + Math.random() * 650);
    return () => window.clearTimeout(timer);
  }, [animate, motionReduced, visiblePets.length]);

  const activeAttack = animate && !motionReduced ? attack : null;
  const activeGroundPound = animate && !motionReduced ? groundPound : null;
  return (
    <div
      className={`raid-assault-scene ${className}`.trim()}
      role="group"
      aria-label={`Top ${visiblePets.length} pets surrounding ${bossName}`}
      data-testid={testId}
    >
      <span className="raid-assault-orbit" aria-hidden="true" />
      {activeGroundPound !== null && (
        <span
          key={activeGroundPound}
          className="raid-assault-shockwave"
          aria-hidden="true"
          data-testid="raid-assault-shockwave"
        />
      )}
      {visiblePets.map((pet, index) => {
        const angle = -Math.PI / 2 + (Math.PI * 2 * index) / visiblePets.length;
        const x = 50 + Math.cos(angle) * 37;
        const y = 50 + Math.sin(angle) * 37;
        const animation = activeGroundPound !== null
          ? 'is-spinning'
          : activeAttack?.index === index
            ? activeAttack.nonce % 2 === 0 ? 'is-smashing-a' : 'is-smashing-b'
            : '';
        const positionStyle = {
          left: `${x}%`,
          top: `${y}%`,
          '--orbit-x': `${x}%`,
          '--orbit-y': `${y}%`,
        } as CSSProperties;
        return (
          <div
            key={pet.id}
            className={`raid-assault-pet ${pet.level === undefined ? '' : 'has-level'} ${animation}`.trim()}
            style={positionStyle}
            title={`#${pet.rank} ${pet.name}${pet.level === undefined ? '' : ` · Lv ${pet.level}`}`}
            aria-label={`Place ${pet.rank}: ${pet.name}${pet.level === undefined ? '' : `, level ${pet.level}`}`}
            data-testid={`raid-assault-pet-${pet.rank}`}
          >
            <RaidArt path={pet.imagePath} label={pet.name} small />
            {pet.level !== undefined && <span className="raid-assault-level" data-testid={`raid-assault-level-${pet.rank}`}>Lv {pet.level}</span>}
            <span className="raid-assault-rank" aria-hidden="true">{pet.rank}</span>
          </div>
        );
      })}
      <div className={`raid-assault-boss ${activeGroundPound !== null ? 'is-ground-pounding' : activeAttack ? activeAttack.nonce % 2 === 0 ? 'is-hit-a' : 'is-hit-b' : ''}`.trim()}>
        <RaidArt path={bossImagePath} label={bossName} testId={bossTestId} enlarge fit="contain" />
      </div>
      {activeAttack && (
        <span key={activeAttack.nonce} className="raid-assault-impact" aria-hidden="true">✦</span>
      )}
    </div>
  );
}
