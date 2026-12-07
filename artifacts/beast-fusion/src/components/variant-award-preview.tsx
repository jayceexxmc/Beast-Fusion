import { useEffect, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { RefreshCw } from 'lucide-react';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { requireDb } from '@/lib/beast-db';
import { loadOwnedVariantCard, type DailySpinnerCard, type VariantCardLookup } from '@/lib/daily-spinner-db';

export function VariantAwardPreview({
  variant,
  variantId,
  item,
  label,
  testId = 'button-variant-award-preview',
}: {
  variant?: VariantCardLookup | null;
  variantId?: string | null;
  item?: SpecimenLike | null;
  label?: string;
  testId?: string;
}) {
  const [card, setCard] = useState<DailySpinnerCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setCard(null);
    setError('');
    if (item) {
      setLoading(false);
      return () => { active = false; };
    }
    if (!variant && !variantId) {
      setLoading(false);
      setError('Variant card details are unavailable.');
      return () => { active = false; };
    }

    setLoading(true);
    const load = async () => {
      let resolvedVariant = variant;
      if (!resolvedVariant && variantId) {
        const { data, error: variantError } = await requireDb().rpc('bf_variant_info', { p_id: variantId });
        if (variantError) throw new Error(variantError.message || 'Variant details could not be loaded.');
        if (!data || typeof data !== 'object' || typeof (data as Record<string, unknown>).id !== 'string') {
          throw new Error('Variant details could not be found.');
        }
        resolvedVariant = data as VariantCardLookup;
      }
      const { data, error: authError } = await requireDb().auth.getUser();
      if (authError || !data.user) throw new Error(authError?.message || 'Sign in to view this variant card.');
      return loadOwnedVariantCard(data.user.id, resolvedVariant!);
    };

    void load()
      .then((loaded) => { if (active) setCard(loaded); })
      .catch((e: unknown) => { if (active) setError(playerErrorMessage(e, 'Variant card could not be loaded.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [item, retry, variant, variantId]);

  const shownCard = item ?? card;
  const variantLabel = label || variant?.label || 'Variant';
  return <div className="variant-award-preview" style={{ display: 'grid', gap: 10, justifyItems: 'start', minWidth: 0 }} data-testid={`panel-${testId}`}>
    {shownCard && <RewardCardPreview item={shownCard} className="reward-card-preview-trigger--stacked" testId={testId}>
      <SpecimenCard item={shownCard} status={`Variant · ${variantLabel}`} testId={`card-${testId}`} />
    </RewardCardPreview>}
    {loading && <p className="row-sub" role="status">Loading your variant card…</p>}
    {error && <div className="notice error" role="alert">
      {error}
      <button type="button" className="text-link eco-linkbtn" onClick={() => setRetry((value) => value + 1)}>
        <RefreshCw size={13} /> Retry card preview
      </button>
    </div>}
  </div>;
}
