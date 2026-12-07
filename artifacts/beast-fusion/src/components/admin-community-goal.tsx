import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Plus, RefreshCw, Save, Search, Trash2, Users } from 'lucide-react';
import { ADMIN_PAGE_SIZE, adminCatalogFiltered, type AdminCatalogEntry } from '@/lib/admin-db';
import { AdminVariantManager } from '@/components/discovery-art';
import { AdminCommunityGoalRewardCreator } from '@/components/admin-community-goal-reward-creator';
import { loadAdminTrophyCatalog } from '@/lib/trophies-db';
import type { Trophy } from '@/components/trophies-ui';
import type { CardVariant } from '@/lib/discovery-art-db';
import {
  deleteAdminCommunityGoal, loadAdminCommunityGoal, loadAdminCommunityGoalRewardOptions, saveAdminCommunityGoal,
  type CommunityGoalAdminState, type CommunityGoalMetric, type CommunityGoalRewardKind, type CommunityGoalRewardOption,
} from '@/lib/community-goal-db';
import { communityGoalStartDateIsMonday, easternMondayStart } from '@/lib/community-goal-schedule';
import './admin-community-goal.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Choice = { value: string; label: string };
type FormState = {
  active: boolean;
  start_date: string;
  title: string;
  description: string;
  metric: CommunityGoalMetric;
  target: string;
  reward_kind: CommunityGoalRewardKind;
  reward_key: string;
  reward_name: string;
  id: string | null;
};

function initialForm(): FormState {
  return {
    id: null,
    active: true,
    start_date: easternMondayStart(),
    title: 'Weekly community goal',
    description: '',
    metric: 'cards_collected',
    target: '10000',
    reward_kind: 'card',
    reward_key: '',
    reward_name: '',
  };
}

function settingsForm(settings: CommunityGoalAdminState['settings'][number] | null): FormState {
  if (!settings) return initialForm();
  return {
    id: settings.id,
    active: settings.active,
    start_date: settings.start_date,
    title: settings.title,
    description: settings.description,
    metric: settings.metric,
    target: String(settings.target),
    reward_kind: settings.reward_kind,
    reward_key: settings.reward_key,
    reward_name: settings.reward_name,
  };
}

export function AdminCommunityGoal({ notify, onOpenCatalog }: { notify: Notify; onOpenCatalog: (catalog: 'card' | 'trophy') => void }) {
  const [state, setState] = useState<CommunityGoalAdminState | null>(null);
  const [form, setForm] = useState<FormState>(initialForm);
  const initialStateLoaded = useRef(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [cards, setCards] = useState<CommunityGoalRewardOption[]>([]);
  const [variants, setVariants] = useState<CommunityGoalRewardOption[]>([]);
  const [trophies, setTrophies] = useState<Trophy[]>([]);
  const [cardTotal, setCardTotal] = useState(0);
  const [variantTotal, setVariantTotal] = useState(0);
  const [trophyLoading, setTrophyLoading] = useState(false);
  const [trophyError, setTrophyError] = useState('');
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [candidateError, setCandidateError] = useState('');
  const [variantCreatorOpen, setVariantCreatorOpen] = useState(false);
  const [variantParentSearch, setVariantParentSearch] = useState('');
  const [variantParents, setVariantParents] = useState<AdminCatalogEntry[]>([]);
  const [variantParentsLoading, setVariantParentsLoading] = useState(false);
  const [variantParentError, setVariantParentError] = useState('');
  const [selectedVariantParent, setSelectedVariantParent] = useState<AdminCatalogEntry | null>(null);
  const [variantManagerParent, setVariantManagerParent] = useState<AdminCatalogEntry | null>(null);
  const [rewardCreatorKind, setRewardCreatorKind] = useState<'card' | 'trophy' | null>(null);
  const parentRequest = useRef(0);

  const loadState = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await loadAdminCommunityGoal();
      setState(result);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not load the weekly community goal.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => { void loadState(); }, [loadState]);

  useEffect(() => {
    if (!state || initialStateLoaded.current) return;
    initialStateLoaded.current = true;
    const firstSetting = state.settings.find(setting => setting.active) ?? state.settings[0] ?? null;
    if (firstSetting) setForm(settingsForm(firstSetting));
  }, [state]);

  useEffect(() => {
    if (form.reward_kind === 'trophy') {
      setCandidateLoading(false);
      setCandidateError('');
      return;
    }
    let active = true;
    setCandidateLoading(true);
    setCandidateError('');
    if (form.reward_kind === 'card') {
      setCards([]);
      setCardTotal(0);
    } else {
      setVariants([]);
      setVariantTotal(0);
    }
    loadAdminCommunityGoalRewardOptions(form.reward_kind, search.trim(), page).then(result => {
      if (!active) return;
      if (form.reward_kind === 'card') {
        setCards(result.entries);
        setCardTotal(result.total);
      } else {
        setVariants(result.entries);
        setVariantTotal(result.total);
      }
    }).catch(error => {
      if (active) setCandidateError(error instanceof Error ? error.message : 'Could not load exclusive rewards.');
    }).finally(() => { if (active) setCandidateLoading(false); });
    return () => { active = false; };
  }, [search, page, form.reward_kind]);

  useEffect(() => {
    if (form.reward_kind !== 'trophy') return;
    let active = true;
    setTrophyLoading(true);
    setTrophyError('');
    loadAdminTrophyCatalog().then(entries => {
       if (active) setTrophies(entries.filter(trophy => trophy.active && trophy.is_public !== false));
    }).catch(error => {
      if (active) setTrophyError(error instanceof Error ? error.message : 'Could not load active trophies.');
    }).finally(() => { if (active) setTrophyLoading(false); });
    return () => { active = false; };
  }, [form.reward_kind]);

  useEffect(() => {
    if (!variantCreatorOpen || form.reward_kind !== 'variant') return;
    const requestId = ++parentRequest.current;
    const timer = window.setTimeout(() => {
      setVariantParentsLoading(true);
      setVariantParentError('');
      void adminCatalogFiltered('animal', variantParentSearch.trim(), 1).then(result => {
        if (parentRequest.current === requestId) {
          setVariantParents(result.entries.filter(entry => !entry.retired));
        }
      }).catch(error => {
        if (parentRequest.current === requestId) {
          setVariantParentError(error instanceof Error ? error.message : 'Could not load base animals.');
        }
      }).finally(() => {
        if (parentRequest.current === requestId) setVariantParentsLoading(false);
      });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      if (parentRequest.current === requestId) parentRequest.current += 1;
    };
  }, [variantCreatorOpen, variantParentSearch, form.reward_kind]);

  const choices = useMemo<Choice[]>(() => {
    const results: Choice[] = form.reward_kind === 'card'
      ? cards.map(card => ({ value: `card:${card.id}`, label: `${card.name} · ${card.rarity} · Power ${card.power}` }))
      : form.reward_kind === 'variant'
        ? variants.map(variant => ({ value: `variant:${variant.id}`, label: `${variant.parent_name} · ${variant.label}` }))
        : trophies
          .filter(trophy => trophy.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
          .map(trophy => ({ value: `trophy:${trophy.id}`, label: `${trophy.name} · Trophy` }));
    const savedValue = form.reward_key ? `${form.reward_kind}:${form.reward_key}` : '';
    if (savedValue && !results.some(choice => choice.value === savedValue) && form.reward_name) {
      results.unshift({ value: savedValue, label: `${form.reward_name} · currently selected` });
    }
    return results;
  }, [cards, variants, trophies, search, form.reward_kind, form.reward_key, form.reward_name]);

  const pageCount = form.reward_kind === 'trophy' ? 1 : Math.max(1, Math.ceil((form.reward_kind === 'card' ? cardTotal : variantTotal) / ADMIN_PAGE_SIZE));
  const activeCandidateLoading = form.reward_kind === 'trophy' ? trophyLoading : candidateLoading;
  const activeCandidateError = form.reward_kind === 'trophy' ? trophyError : candidateError;
  const candidateSummary = activeCandidateLoading
    ? 'Loading rewards…'
    : activeCandidateError || (form.reward_kind === 'trophy'
      ? `${choices.length} matching active trophies`
      : `${form.reward_kind === 'card' ? cardTotal : variantTotal} matching exclusive rewards`);

  const updateForm = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm(current => ({ ...current, [key]: value }));

  const changeRewardKind = (kind: CommunityGoalRewardKind) => {
    setForm(current => ({ ...current, reward_kind: kind, reward_key: '', reward_name: '' }));
    setPage(1);
    setVariantCreatorOpen(false);
    setSelectedVariantParent(null);
    setVariantManagerParent(null);
    setRewardCreatorKind(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!communityGoalStartDateIsMonday(form.start_date)) {
      notify('Choose a Monday. Community goals run Monday through Sunday, Eastern time.', 'error');
      return;
    }
    if (!form.reward_key) {
      notify('Choose an active reward first.', 'error');
      return;
    }
    const target = Number(form.target);
    if (!Number.isSafeInteger(target) || target < 1 || target > 1_000_000_000_000) {
      notify('Enter a whole-number goal target.', 'error');
      return;
    }
    setSaving(true);
    try {
      const wasEditing = Boolean(form.id);
      const result = await saveAdminCommunityGoal({
        id: form.id,
        active: form.active,
        start_date: form.start_date,
        title: form.title.trim(),
        description: form.description.trim(),
        metric: form.metric,
        target,
        reward_kind: form.reward_kind,
        reward_key: form.reward_key,
        reward_name: form.reward_name,
      });
      setState(result);
      const savedSetting = result.settings.find(setting => setting.id === result.saved_setting_id) ?? null;
      if (savedSetting) setForm(settingsForm(savedSetting));
      notify(wasEditing ? 'Weekly community goal updated.' : 'Weekly community goal created.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save the weekly community goal.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeGoal = async (setting: CommunityGoalAdminState['settings'][number]) => {
    if (deletingId) return;
    const confirmed = window.confirm(
      `Delete “${setting.title}”? It will disappear from Home and stop future progress. Rewards already sent stay claimable. This cannot be undone.`,
    );
    if (!confirmed) return;
    setDeletingId(setting.id);
    try {
      const result = await deleteAdminCommunityGoal(setting.id);
      setState(result);
      if (form.id === setting.id) {
        const nextSetting = result.settings.find(item => item.active) ?? result.settings[0] ?? null;
        setForm(nextSetting ? settingsForm(nextSetting) : initialForm());
      }
      notify('Weekly community goal deleted. Already-sent rewards remain claimable.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the weekly community goal.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const metricLabels: Record<CommunityGoalMetric, string> = {
    cards_collected: 'card copies',
    coins_gained: 'coins earned',
    coins_spent: 'coins spent',
    minigames_played: 'minigames',
    battles_played: 'battles',
    fusions_created: 'fusions',
    crates_opened: 'crates',
  };

  const createNewGoal = () => {
    setForm(initialForm());
    setPage(1);
  };

  const handleCreatedVariant = (variant: CardVariant) => {
    const option = { id: variant.id, parent_name: variant.parent_name || '', label: variant.label };
    setVariants(current => [option, ...current.filter(entry => entry.id !== variant.id)]);
    setVariantTotal(current => current + 1);
    setForm(current => ({
      ...current,
      reward_kind: 'variant',
      reward_key: variant.id,
      reward_name: option.parent_name ? `${option.parent_name} · ${variant.label}` : variant.label,
    }));
    setSearch(variant.label);
    setPage(1);
    setVariantCreatorOpen(false);
    setSelectedVariantParent(null);
    setVariantManagerParent(null);
  };
  const handleCreatedReward = ({ kind, option }: { kind: 'card' | 'trophy'; option: CommunityGoalRewardOption }) => {
    if (kind === 'card') {
      setCards(current => [option, ...current.filter(entry => entry.id !== option.id)]);
      setCardTotal(current => current + 1);
      setForm(current => ({
        ...current,
        reward_kind: 'card',
        reward_key: option.id,
        reward_name: `${option.name} · ${option.rarity} · Power ${option.power}`,
      }));
    } else {
      setForm(current => ({
        ...current,
        reward_kind: 'trophy',
        reward_key: option.id,
        reward_name: option.name ?? '',
      }));
      void loadAdminTrophyCatalog().then(entries => setTrophies(entries.filter(trophy => trophy.active && trophy.is_public !== false))).catch(error => {
        notify(error instanceof Error ? error.message : 'The trophy was created, but the reward list could not be refreshed.', 'error');
      });
    }
    setSearch(option.name ?? '');
    setPage(1);
    setRewardCreatorKind(null);
  };

  return <main className="page-wrap admin-community-goal">
    <div className="page-heading">
      <div>
        <div className="eyebrow">Admin · shared progress</div>
        <h1>Weekly community goals</h1>
        <p className="subhead">Run several shared goals at once. Each completed goal sends its own exclusive reward to every current player’s Inbox.</p>
      </div>
      <button className="btn ghost" onClick={() => void loadState(true)} disabled={refreshing || loading} data-testid="community-goal-refresh">
        <RefreshCw size={15} className={refreshing ? 'spin' : ''} /> Refresh
      </button>
    </div>

    <section className="community-admin-status" aria-live="polite" data-testid="community-goal-status">
      <div className="community-admin-status-icon"><Users size={20} /></div>
      <div className="community-admin-status-copy">
        <strong>This week’s shared progress</strong>
        {loading ? <span>Loading weekly goals…</span> : !state?.current_week.length
          ? <span>No goals are running yet. Save an active goal to start tracking shared progress.</span>
          : <div className="community-admin-current-goals">
            {state.current_week.map(week => {
              const progress = Math.max(0, Number(week.progress || 0));
              const target = Math.max(1, Number(week.target || 1));
              const percentage = Math.min(100, Math.round(progress / target * 100));
              return <div className="community-admin-current-goal" key={`${week.goal_id}-${week.week_start}`}>
                <div className="community-admin-progress-head">
                  <div>
                    <strong>{week.title}</strong>
                    <span>{week.completed_at ? 'Completed this week' : week.active ? `Progress · ${metricLabels[week.metric]}` : 'Paused this week'}</span>
                  </div>
                  <b>{progress.toLocaleString()} / {target.toLocaleString()}</b>
                </div>
                <div className="community-admin-progress"><span style={{ width: `${percentage}%` }} /></div>
                {week.completed_at && <p>Inbox reward sent to {Number(week.recipient_count).toLocaleString()} players.</p>}
              </div>;
            })}
          </div>}
      </div>
    </section>

    <section className="community-admin-saved" data-testid="community-goal-configured-list">
      <div className="community-admin-form-heading">
        <div><div className="eyebrow">Goal management</div><h2>Configured weekly goals</h2></div>
        <button type="button" className="btn ghost" onClick={createNewGoal} disabled={deletingId !== null} data-testid="community-goal-new">
          <Plus size={16} /> Add another goal
        </button>
      </div>
      {state?.settings.length ? <div className="community-admin-saved-list">
        {state.settings.map(setting => {
          const week = state.current_week.find(item => item.goal_id === setting.id);
          const progress = Math.max(0, Number(week?.progress || 0));
          const target = Math.max(1, Number(week?.target || setting.target));
          const percentage = Math.min(100, Math.round(progress / target * 100));
          return <article className={`community-admin-saved-goal${form.id === setting.id ? ' is-selected' : ''}`} key={setting.id}>
            <div className="community-admin-saved-copy">
              <strong>{setting.title}</strong>
              <span>{setting.active ? 'Active' : 'Paused'} · first week {setting.start_date} · {metricLabels[setting.metric]} · target {Number(setting.target).toLocaleString()}</span>
              <span>Reward: {setting.reward_name}</span>
              {week && <div className="community-admin-progress"><span style={{ width: `${percentage}%` }} /></div>}
            </div>
            <div className="community-admin-goal-actions">
              <button type="button" className="btn ghost" onClick={() => setForm(settingsForm(setting))} disabled={deletingId !== null} aria-label={`Edit ${setting.title}`}>
                Edit
              </button>
              <button type="button" className="btn danger" onClick={() => void removeGoal(setting)}
                disabled={saving || deletingId !== null} aria-label={`Delete ${setting.title}`}
                data-testid={`community-goal-delete-${setting.id}`}>
                <Trash2 size={15} />{deletingId === setting.id ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </article>;
        })}
      </div> : !loading && <p className="community-admin-empty">No goals configured. Add the first goal below.</p>}
    </section>

    <form className="community-admin-form" onSubmit={save}>
      <div className="community-admin-form-heading">
        <div><div className="eyebrow">Goal settings</div><h2>{form.id ? 'Edit weekly challenge' : 'Create a weekly challenge'}</h2></div>
        <label className="community-admin-active"><input type="checkbox" checked={form.active} onChange={event => updateForm('active', event.target.checked)} /> Active</label>
      </div>

      <div className="community-admin-grid">
        <label className="community-admin-field community-admin-full">
          <span>Goal title</span>
          <input value={form.title} maxLength={120} onChange={event => updateForm('title', event.target.value)} required data-testid="community-goal-title" />
        </label>
        <label className="community-admin-field community-admin-full">
          <span>Short description</span>
          <textarea value={form.description} maxLength={500} rows={3} onChange={event => updateForm('description', event.target.value)} placeholder="Tell players what the whole community is working toward." />
        </label>
        <label className="community-admin-field">
          <span>First week starts (Monday)</span>
          <input type="date" value={form.start_date} onChange={event => updateForm('start_date', event.target.value)} required data-testid="community-goal-start-date" />
          <small>Weekly runs begin on this Eastern Monday and repeat each week.</small>
        </label>
        <label className="community-admin-field">
          <span>What should players contribute?</span>
          <select value={form.metric} onChange={event => updateForm('metric', event.target.value as CommunityGoalMetric)}>
            <option value="cards_collected">Collect card copies</option>
            <option value="coins_gained">Earn coins</option>
            <option value="coins_spent">Spend coins</option>
            <option value="minigames_played">Play minigames</option>
            <option value="battles_played">Play battles</option>
            <option value="fusions_created">Make fusions</option>
            <option value="crates_opened">Open crates</option>
          </select>
        </label>
        <label className="community-admin-field">
          <span>Community target</span>
          <input type="number" inputMode="numeric" min="1" max="1000000000000" step="1" value={form.target} onChange={event => updateForm('target', event.target.value)} required data-testid="community-goal-target" />
        </label>
        <label className="community-admin-field">
          <span>Exclusive reward type</span>
          <select value={form.reward_kind} onChange={event => changeRewardKind(event.target.value as CommunityGoalRewardKind)} data-testid="community-goal-reward-kind">
            <option value="card">Exclusive card</option>
            <option value="variant">Exclusive variant</option>
            <option value="trophy">Trophy</option>
          </select>
        </label>
        <div className="community-admin-field">
          <span>Exclusive reward</span>
          <label className="community-admin-search community-admin-reward-search">
            <Search size={17} />
            <input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}
              placeholder={form.reward_kind === 'trophy' ? 'Search trophies by name' : form.reward_kind === 'variant' ? 'Search variants by name or base animal' : 'Search exclusive cards by name'}
              aria-label="Search community goal rewards by name" data-testid="community-goal-reward-search" />
          </label>
          <select
            value={form.reward_key ? `${form.reward_kind}:${form.reward_key}` : ''}
            onChange={event => {
              const choice = choices.find(item => item.value === event.target.value);
              const rewardName = form.reward_kind === 'variant'
                ? choice?.label
                : choice?.label.split(' · ').slice(0, form.reward_kind === 'card' ? -2 : -1).join(' · ');
              setForm(current => ({
                ...current,
                reward_key: event.target.value.split(':', 2)[1] || '',
                reward_name: rewardName || choice?.label || '',
              }));
            }}
            required
            data-testid="community-goal-reward"
          >
            <option value="">Choose an exclusive reward</option>
            {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
          <small>{candidateSummary}</small>
        </div>
      </div>

      {(form.reward_kind === 'card' || form.reward_kind === 'trophy') && <div className="community-admin-create-reward-actions">
        <button type="button" className="btn ghost" onClick={() => setRewardCreatorKind(form.reward_kind as 'card' | 'trophy')}>
          <Plus size={15} />{form.reward_kind === 'card' ? 'Create exclusive card' : 'Create trophy'}
        </button>
      </div>}
      {rewardCreatorKind && <AdminCommunityGoalRewardCreator
        kind={rewardCreatorKind}
        onCreated={handleCreatedReward}
        onCancel={() => setRewardCreatorKind(null)}
      />}

      {form.reward_kind === 'variant' && <section className="community-admin-variant-create" data-testid="community-goal-variant-create">
        <div className="community-admin-variant-create-copy">
          <strong>Create an exclusive variant here</strong>
          <span>Choose its base animal and create the variant without leaving weekly goals. It will be marked exclusive automatically and selected as this goal’s reward.</span>
        </div>
        {!variantCreatorOpen
          ? <button type="button" className="btn ghost" onClick={() => setVariantCreatorOpen(true)} data-testid="community-goal-open-variant-creator">
            <Plus size={15} /> Create exclusive variant
          </button>
          : <div className="community-admin-variant-create-fields">
            <label className="community-admin-field">
              <span>Search for a base animal</span>
              <input
                value={variantParentSearch}
                onChange={event => {
                  setVariantParentSearch(event.target.value);
                  setSelectedVariantParent(null);
                }}
                placeholder="Search animal catalog"
                data-testid="community-goal-variant-parent-search"
              />
            </label>
            <label className="community-admin-field">
              <span>Base animal</span>
              <select
                value={selectedVariantParent?.identity ?? ''}
                onChange={event => setSelectedVariantParent(variantParents.find(entry => entry.identity === event.target.value) ?? null)}
                disabled={variantParentsLoading}
                data-testid="community-goal-variant-parent"
              >
                <option value="">{variantParentsLoading ? 'Loading animals…' : 'Choose a base animal'}</option>
                {selectedVariantParent && !variantParents.some(entry => entry.identity === selectedVariantParent.identity) && <option value={selectedVariantParent.identity}>{selectedVariantParent.name} · {selectedVariantParent.rarity}</option>}
                {variantParents.map(entry => <option key={entry.identity} value={entry.identity}>{entry.name} · {entry.rarity}</option>)}
              </select>
              {variantParentError && <small role="alert">{variantParentError}</small>}
              {!variantParentError && !variantParentsLoading && !variantParents.length && <small>No active base animals match this search.</small>}
            </label>
            <div className="community-admin-variant-create-actions">
              <button type="button" className="btn ghost" onClick={() => { setVariantCreatorOpen(false); setSelectedVariantParent(null); }} data-testid="community-goal-close-variant-creator">Cancel</button>
              <button type="button" className="btn primary" disabled={!selectedVariantParent || variantParentsLoading} onClick={() => setVariantManagerParent(selectedVariantParent)} data-testid="community-goal-create-variant">
                Create variant for this animal <ArrowRight size={15} />
              </button>
            </div>
          </div>}
      </section>}

      <div className="community-admin-note">
        <div><strong>Need to create a reward?</strong><span>{form.reward_kind === 'trophy'
          ? 'Add or edit an active trophy in the Trophy Catalog. Only active trophies can be selected.'
          : form.reward_kind === 'variant'
            ? 'New variants created here are exclusive. To create a new base animal, use the animal catalog first.'
            : 'Add an animal card in the catalog and mark it Exclusive. Only active exclusive cards can be selected.'}</span></div>
        <button type="button" className="btn ghost" onClick={() => onOpenCatalog(form.reward_kind === 'trophy' ? 'trophy' : 'card')}>{form.reward_kind === 'trophy' ? 'Open trophy catalog' : 'Open animal catalog'} <ArrowRight size={15} /></button>
      </div>

      <div className="community-admin-actions">
        <span>Each goal has its own global progress and reward. Weeks run Monday through Sunday, Eastern time. The selected Monday starts its weekly schedule.</span>
        <button className="btn primary" type="submit" disabled={saving || loading || deletingId !== null || !form.reward_key} data-testid="community-goal-save">
          <Save size={16} /> {saving ? 'Saving…' : form.id ? 'Save changes' : 'Create weekly goal'}
        </button>
      </div>
    </form>

    <div className="community-admin-candidates">
      <div className="community-admin-candidate-heading"><div><div className="eyebrow">Reward catalog</div><h2>Choose an existing exclusive item</h2></div></div>
      <div className="community-admin-page">
        <span>{activeCandidateLoading ? 'Searching…' : `Page ${page} of ${pageCount}`}</span>
        <div><button type="button" className="btn ghost" onClick={() => setPage(value => Math.max(1, value - 1))} disabled={page <= 1 || activeCandidateLoading}>Previous</button><button type="button" className="btn ghost" onClick={() => setPage(value => Math.min(pageCount, value + 1))} disabled={page >= pageCount || activeCandidateLoading}>Next</button></div>
      </div>
    </div>
    {variantManagerParent && <AdminVariantManager
      parentIdentity={variantManagerParent.identity}
      parentName={variantManagerParent.name}
      close={() => setVariantManagerParent(null)}
      notify={notify}
      onChanged={() => undefined}
      exclusiveOnly
      createOnly
      allowArtUpload
      onVariantCreated={handleCreatedVariant}
    />}
  </main>;
}
