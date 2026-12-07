import { ArrowLeft, PawPrint } from 'lucide-react';
import { Link } from 'wouter';
import { ProfileCareShowcase } from '@/components/profile-care-showcase';
import './care.css';
import './care-pet-leaderboard.css';

export function CarePetProfilePage({ profileId }: { profileId: string }) {
  const owner = new URLSearchParams(window.location.search).get('player')?.trim() || 'Player';
  return <main className="page-wrap care care-pet-leaderboard care-pet-public-profile">
    <header className="care-pet-leaderboard-heading">
      <Link href="/minigames/care/leaderboard" className="icon-btn" aria-label="Back to Care Den leaderboard"><ArrowLeft size={16} /></Link>
      <div className="care-pet-leaderboard-title">
        <div className="eyebrow"><PawPrint size={13} aria-hidden="true" /> Public Care Den pets</div>
        <h1>{owner}&apos;s companions</h1>
        <p>Only the player&apos;s three highest-ranked Care Den pets are shown here.</p>
      </div>
    </header>
    <ProfileCareShowcase profileId={profileId} />
  </main>;
}
