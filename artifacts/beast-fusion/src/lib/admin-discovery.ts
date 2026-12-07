import { useCallback, useEffect, useState } from 'react';
import { requireDb } from './beast-db';

const DISCOVERY_KEY = 'beast_fusion_admin_entry_discovered';

/**
 * This is only a persisted UI-discovery flag. It never grants admin privileges;
 * bf_admin_status and the server-side admin checks remain authoritative.
 */
export function useAdminEntryDiscovery(userId?: string | null) {
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(Boolean(userId));

  useEffect(() => {
    let active = true;
    setUnlocked(false);
    setLoading(Boolean(userId));
    if (!userId) return () => { active = false; };

    const db = requireDb();
    const sync = (id?: string, metadata?: Record<string, unknown>) => {
      if (active) setUnlocked(id === userId && metadata?.[DISCOVERY_KEY] === true);
    };
    void db.auth.getUser().then(({ data, error }) => {
      if (error) throw error;
      sync(data.user?.id, data.user?.user_metadata);
    }).catch(() => sync()).finally(() => { if (active) setLoading(false); });

    const { data: { subscription } } = db.auth.onAuthStateChange((_event, session) => {
      sync(session?.user.id, session?.user.user_metadata);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [userId]);

  const persistUnlock = useCallback(async () => {
    if (!userId) throw new Error('Sign in before unlocking this menu.');
    const db = requireDb();
    const { data, error } = await db.auth.getUser();
    if (error) throw error;
    if (data.user?.id !== userId) throw new Error('Your account changed. Reload the profile and try again.');
    if (data.user.user_metadata?.[DISCOVERY_KEY] !== true) {
      const { error: updateError } = await db.auth.updateUser({ data: { [DISCOVERY_KEY]: true } });
      if (updateError) throw updateError;
    }
    setUnlocked(true);
  }, [userId]);

  return { unlocked, loading, persistUnlock };
}
