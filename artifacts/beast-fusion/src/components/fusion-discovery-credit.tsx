import { useEffect, useState } from 'react';
import { fusionDiscovery, type FusionDiscovery } from '@/lib/fusion-db';

export function FusionDiscoveryCredit({ cardId }: { cardId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ credit?: FusionDiscovery; error?: string }>({});
  useEffect(() => {
    let active = true;
    setState({});
    fusionDiscovery(cardId).then(credit => { if (active) setState({ credit }); }).catch(e => {
      if (active) setState({ error: e?.message || 'Could not load discovery credit.' });
    });
    return () => { active = false; };
  }, [cardId, attempt]);
  return <div className="row-sub" style={{ marginTop: 12 }} data-testid="text-fusion-founder" aria-live="polite">
    {state.error ? <>First discovery unavailable: {state.error} <button type="button" className="text-link eco-linkbtn" onClick={() => setAttempt(n => n+1)}>Retry</button></>
      : !state.credit ? 'Loading first discovery…'
      : state.credit.founder_username ? <>Discovered by <strong>{state.credit.founder_username}</strong>{state.credit.discovered_at && <> · {new Date(state.credit.discovered_at).toLocaleDateString()}</>}</>
      : 'First discoverer not recorded.'}
  </div>;
}
