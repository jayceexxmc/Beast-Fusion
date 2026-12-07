import { useEffect, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { PawPrint, RefreshCw } from 'lucide-react';
import { loadProfileCareShowcase } from '@/lib/profile-care-showcase';
import type { ProfileCarePet } from '@workspace/api-client-react';
import './profile-care-showcase.css';

function PetCard({ pet, place }: { pet: ProfileCarePet; place: number }) {
  const [artFailed, setArtFailed] = useState(false);
  const needed = 800 + (pet.level - 1) * 80;
  const progress = Math.min(100, Math.max(0, pet.xp / Math.max(needed, 1) * 100));
  const elements = [pet.card.element, pet.card.secondary_element, pet.card.tertiary_element].filter(Boolean);
  const rarity = pet.card.rarity ? pet.card.rarity[0].toUpperCase() + pet.card.rarity.slice(1) : 'Common';
  return <article className="profile-care-pet" data-testid={`profile-care-pet-${place}`}>
    <div className="profile-care-pet-top"><span className="profile-care-rank">#{place}</span><span>Care Den · Lv {pet.level}</span></div>
    <div className={`profile-care-art ${pet.card.element.toLowerCase()}`}>
      {(!pet.art_url || artFailed) && <span className="profile-care-art-fallback"><PawPrint size={23} />{pet.card.name}</span>}
      {pet.art_url && !artFailed && <img src={pet.art_url} alt={`${pet.card.name} artwork`} loading="lazy"
        style={{ objectPosition: `${pet.card.crop_x ?? 50}% ${pet.card.crop_y ?? 50}%` }}
        onError={() => setArtFailed(true)} />}
      <span className="profile-care-power">{pet.card.power}</span>
    </div>
    <div className="profile-care-pet-copy">
      <h3>{pet.card.name}</h3>
      {pet.card.pet_nickname && <p className="profile-care-pet-nickname">Care Den name: {pet.card.pet_nickname}</p>}
      <div className="profile-care-pet-meta"><span>{rarity}</span><span>{elements.join(' · ')}</span><span>{pet.card.category}</span></div>
      <div className="profile-care-pet-progress" role="progressbar" aria-label={`${pet.card.name} Care Den experience`}
        aria-valuemin={0} aria-valuemax={needed} aria-valuenow={Math.min(needed, Math.max(0, pet.xp))} aria-valuetext={`${pet.xp} of ${needed} XP`}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <small>{pet.xp.toLocaleString()} / {needed.toLocaleString()} XP to next level</small>
    </div>
  </article>;
}

export function ProfileCareShowcase({ profileId }: { profileId?: string }) {
  const [pets, setPets] = useState<ProfileCarePet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    if (!profileId) {
      setPets([]);
      setLoading(false);
      return () => { active = false; };
    }
    setPets([]);
    setLoading(true);
    setError('');
    loadProfileCareShowcase(profileId)
      .then((result) => { if (active) setPets(result.pets); })
      .catch((cause: unknown) => { if (active) setError(playerErrorMessage(cause, 'The Care Den showcase is unavailable.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profileId, retry]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') setRetry((value) => value + 1);
    };
    const timer = window.setInterval(refreshWhenVisible, 60_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  if (!profileId) return null;
  return <section className="panel profile-care-showcase" aria-labelledby="profile-care-showcase-heading">
    <div className="section-head">
      <div><h2 id="profile-care-showcase-heading">Top Care Den Pets</h2><p className="row-sub">Public ranking of owned companions by Care Den level, then XP.</p></div>
      <span className="pill"><PawPrint size={14} /> Up to 3</span>
    </div>
    {error ? <div className="notice error" role="alert">{error}
      <button type="button" className="btn secondary" onClick={() => setRetry((value) => value + 1)}><RefreshCw size={14} />Retry</button>
    </div> : loading ? <div className="loading-shimmer profile-care-loading" aria-label="Loading top Care Den pets" />
      : pets.length ? <div className="profile-care-rail" role="list" aria-label="Top Care Den pets">
        {pets.map((pet, index) => <div role="listitem" key={pet.card.id}><PetCard pet={pet} place={index + 1} /></div>)}
      </div> : <p className="row-sub">Care Den companions will appear here once they have companion progress.</p>}
  </section>;
}
