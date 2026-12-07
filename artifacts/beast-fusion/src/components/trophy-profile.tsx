import { useEffect, useState } from 'react';
import { TrophyProfileShowcase, type Trophy } from './trophies-ui';
import { loadTrophyShowcase } from '@/lib/trophies-db';

export function TrophyProfile({ profileId }: { profileId?: string | null }) {
  const [trophies, setTrophies] = useState<Trophy[]>([]);
  const [loading, setLoading] = useState(Boolean(profileId));
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    if (!profileId) {
      setTrophies([]);
      setError('');
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    setError('');
    void loadTrophyShowcase(profileId).then(value => {
      if (live) setTrophies(value);
    }).catch(() => {
      if (live) { setTrophies([]); setError('Featured trophies could not be loaded.'); }
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [profileId]);
  return <TrophyProfileShowcase trophies={trophies} loading={loading} error={error} />;
}
