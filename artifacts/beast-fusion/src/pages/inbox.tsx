import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, ArrowRight, CheckCheck, Gem, Gift, Inbox as InboxIcon, Mail, MailOpen, Medal, Package, RefreshCw, ShieldCheck, Swords, Trash2, Trophy } from 'lucide-react';
import { Link } from 'wouter';
import { claimInboxGifts, deleteInboxMessage, deleteMinigameInboxMessages, deleteMinigameWeeklyResults, loadInbox, markAllInboxRead, readInboxMessage, type InboxClaim, type InboxFilter, type InboxMessage, type InboxPage } from '@/lib/inbox-db';
import { giftText, shopGrantDetail, summarizeAcceptedRewards } from '@/lib/inbox-reward-summary';
import type { CrateOpening } from '@/lib/economy-db';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { useEconomy } from '@/components/economy-provider';
import { useInboxBadge } from '@/components/inbox-provider';
import { FriendMessageComposer } from '@/components/friend-message-composer';
import { InboxBfaGradeResultPreview, InboxCardRewards } from '@/components/inbox-card-rewards';
import { VariantAwardPreview } from '@/components/variant-award-preview';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { RaidArt } from '@/components/raid-art';
import { PhoneInboxSetup } from '@/components/phone-inbox-setup';
import { AdminComplexAbilityRequests } from '@/components/admin-complex-ability-requests';
import type { CardRecord } from '@/lib/beast-db';
import { useAdminStatus } from '@/lib/admin-db';
import { loadRankedAdmin, rankedCustomArtUrl, reviewRankedCustom, type RankedCustomRequest } from '@/lib/ranked-db';
import { COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import { isWeeklyMinigame, weeklyBoardHref, weeklyBoardInfo } from '@/lib/minigame-weekly-db';
import './youknow-leaderboard.css';
import './inbox.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;
const PAGE = 20;
/** Only same-app relative paths: no protocol, no protocol-relative, no backslashes. */
const safePath = (p?: string | null) => (p && /^\/(?![\/\\])[A-Za-z0-9\-._~\/?=&%]*$/.test(p) ? p : null);
const inboxActionPath = (p?: string | null) => {
  const path = safePath(p);
  return path === '/care' ? '/minigames/care' : path;
};
const actionLabel = (path: string) => path === '/minigames/care'
  ? 'Open Care Den'
  : path === '/collection' ? 'Open Collection'
  : path.startsWith('/minigames/gladiator-pit?bet=') ? 'Open Gladiator Pit'
  : path.startsWith('/minigames/join?token=') ? 'Join minigame room'
  : path.startsWith('/minigames/trophy-wars?invite=') ? 'Join Trophy Wars co-op'
  : path.startsWith('/raids?code=') ? 'Join raid room'
  : /^\/raids?(?:\/|\?|$)/.test(path) ? 'Open this raid'
  : path.startsWith('/admin?art-report=') ? 'Review reported art'
  : path.startsWith('/admin') ? 'Open review' : 'Open';
const renderInboxBody = (body: string) => body.split(/(Fusion Cells?)/gi).map((part, index) =>
  /^Fusion Cells?$/i.test(part) ? <span key={index}><FusionCellIcon size={14} />{part}</span> : part,
);
const publicPitArt = (path?: string | null) => !path ? null : /^(shared|discovery):/.test(path) ? path : `shared:${path}`;

function InboxCustomProposalArt({ request }: { request: RankedCustomRequest }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setSrc(null);
    if (request.image_path) {
      void rankedCustomArtUrl(request.image_path)
        .then((url) => { if (active) setSrc(url); })
        .catch(() => { if (active) setSrc(null); });
    }
    return () => { active = false; };
  }, [request.image_path]);

  return src && request.image_path
    ? <CardArtworkMedia
        className="inbox-custom-review-art"
        src={src}
        path={request.image_path}
        alt={`${request.name || 'Custom card'} proposal artwork`}
        loading="lazy"
        style={{ objectPosition: `${request.crop_x ?? 50}% ${request.crop_y ?? 50}%` }}
      />
    : <div className="inbox-custom-review-art inbox-custom-review-art-empty">Artwork loading…</div>;
}

export function InboxPageView({ refresh, notify, cards, userId }: { refresh: () => void; notify: Notify; cards: CardRecord[]; userId: string }) {
  const eco = useEconomy();
  const badge = useInboxBadge();
  const adminStatus = useAdminStatus(userId);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [data, setData] = useState<InboxPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [deletingMinigameMessages, setDeletingMinigameMessages] = useState(false);
  const [deletingWeeklyResults, setDeletingWeeklyResults] = useState(false);
  const [acceptAllProgress, setAcceptAllProgress] = useState<{ done: number; total: number } | null>(null);
  const [acceptAllSummary, setAcceptAllSummary] = useState<{ completed: number; failed: number; rewards: string[] } | null>(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [openings, setOpenings] = useState<CrateOpening[]>([]);
  const [compose, setCompose] = useState<'new' | { id: string; name: string } | null>(null);
  const [customProposals, setCustomProposals] = useState<RankedCustomRequest[]>([]);
  const [customProposalsLoading, setCustomProposalsLoading] = useState(false);
  const [customProposalsError, setCustomProposalsError] = useState('');
  const [reviewingCustomProposal, setReviewingCustomProposal] = useState<string | null>(null);
  const ecoReload = useRef(eco.reload); ecoReload.current = eco.reload;
  const bumpRef = useRef(badge.bump); bumpRef.current = badge.bump;
  const names: Record<string, string> = Object.fromEntries((eco.state?.crates ?? []).map((c) => [c.key, c.name]));

  const load = useCallback(async () => {
    try { setData(await loadInbox(page, filter)); setError(''); } catch (e) { setError(errText(e)); } finally { setLoading(false); }
  }, [page, filter]);
  useEffect(() => { setLoading(true); void load(); }, [load, badge.version]);

  const loadCustomProposals = useCallback(async () => {
    if (!adminStatus.admin) return;
    setCustomProposalsLoading(true);
    try {
      const requests = await loadRankedAdmin();
      setCustomProposals(requests.filter((request) => request.status === 'pending'));
      setCustomProposalsError('');
    } catch (e) {
      setCustomProposalsError(errText(e));
    } finally {
      setCustomProposalsLoading(false);
    }
  }, [adminStatus.admin]);
  useEffect(() => {
    if (adminStatus.admin) void loadCustomProposals();
    else setCustomProposals([]);
  }, [adminStatus.admin, loadCustomProposals]);

  const approveCustomProposal = async (request: RankedCustomRequest) => {
    if (!adminStatus.admin || reviewingCustomProposal) return;
    setReviewingCustomProposal(request.id);
    try {
      await reviewRankedCustom(request.id, true, '');
      notify(`“${request.name || 'Custom card'}” approved. The player has been notified in Inbox.`, 'success');
      await loadCustomProposals();
    } catch (e) {
      notify(`Could not confirm the approval: ${errText(e)} The review queue is refreshing; if the proposal remains, retrying is safe.`, 'error');
      await loadCustomProposals();
    } finally {
      setReviewingCustomProposal(null);
    }
  };

  const msg = data?.messages.find((m) => m.id === openId) ?? null;
  const gladiatorResult = msg?.gladiator_result;
  const showGladiatorResult = !!gladiatorResult
    && !!gladiatorResult.fighter_a?.identity && !!gladiatorResult.fighter_a?.name
    && !!gladiatorResult.fighter_b?.identity && !!gladiatorResult.fighter_b?.name
    && !!gladiatorResult.winner_identity;
  const weeklyGame = msg?.gifts.find(g => g.kind === 'minigame_weekly_mythic' || g.kind === 'minigame_weekly_unowned_card')?.key ?? '';
  const weeklyBoard = isWeeklyMinigame(weeklyGame) ? weeklyBoardInfo(weeklyGame) : null;
  const weeklyBoardLink = weeklyBoard ? weeklyBoardHref(weeklyBoard.baseGame, weeklyBoard.selection ?? undefined) : '/minigames';
  const destination = inboxActionPath(msg?.action_path);
  const open = async (m: InboxMessage) => {
    setOpenId(m.id);
    if (!m.read_at) {
      try { await readInboxMessage(m.id); setData((d) => d && { ...d, unread: Math.max(0, d.unread - 1), messages: d.messages.map((x) => x.id === m.id ? { ...x, read_at: new Date().toISOString() } : x) }); bumpRef.current(); }
      catch (e) { notify(errText(e), 'error'); }
    }
  };
  const claim = async (m: InboxMessage) => {
    if (busy) return; setBusy(true);
    try {
      const r = await claimInboxGifts(m.id);
      setData((d) => d && { ...d, messages: d.messages.map((x) => x.id === m.id ? { ...x, claimed_at: x.claimed_at ?? new Date().toISOString(), rewards: r } : x) });
      const leagueReward = r.league_reward;
      const leagueText = leagueReward?.kind === 'card' ? `League card awarded: ${leagueReward.card?.name ?? leagueReward.rarity ?? 'card'}.`
        : leagueReward?.kind === 'variant' ? `League variant awarded: ${leagueReward.variant?.parent_name ?? 'card'} · ${leagueReward.variant?.label ?? 'variant'}.`
          : leagueReward?.kind === 'variant_token' ? 'No eligible variant remained; a Variant Token was awarded.' : '';
      const shopSummary = r.shop_items?.map((item) => `${item.name}: ${shopGrantDetail(item.result)}`).join('; ');
      notify(r.already_applied ? 'Already claimed. Showing your saved rewards.' : shopSummary ? `Shop gift claimed. ${shopSummary}` : leagueText || (r.mythic_cards?.length ? `Gifts claimed. Mythics awarded: ${r.mythic_cards.map((c) => c.name).join(', ')}.` : 'Gifts claimed and saved.'), 'success');
      if (r.openings?.length) setOpenings(r.openings);
      refresh(); void ecoReload.current(); bumpRef.current();
    } catch (e) { notify(errText(e), 'error'); void load(); }
    finally { setBusy(false); }
  };
  const acceptAllRewards = async () => {
    if (busy || !data?.unclaimed) return;
    const total = data.unclaimed;
    const pageCount = Math.max(1, Math.ceil(data.total / PAGE));
    const collectedOpenings: CrateOpening[] = [];
    const collectedClaims: InboxClaim[] = [];
    let completed = 0;
    let failed = 0;

    setBusy(true);
    setAcceptAllSummary(null);
    setAcceptAllProgress({ done: 0, total });
    try {
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
        const inboxPage = pageIndex === page ? data : await loadInbox(pageIndex);
        for (const message of inboxPage.messages) {
          if (message.claimed_at || message.gifts.length === 0) continue;
          try {
            const result = await claimInboxGifts(message.id);
            completed += 1;
            collectedClaims.push(result);
            collectedOpenings.push(...(result.openings ?? []));
          } catch {
            // A reward that is temporarily unavailable stays claimable; keep
            // processing the other messages instead of stopping the whole batch.
            failed += 1;
          }
          setAcceptAllProgress({ done: completed + failed, total });
        }
      }

      if (collectedOpenings.length) {
        setOpenings([...new Map(collectedOpenings.map((opening) => [opening.id, opening])).values()]);
      }
      await load();
      if (completed || failed) {
        refresh();
        void ecoReload.current();
        bumpRef.current();
      }
      setAcceptAllSummary({ completed, failed, rewards: summarizeAcceptedRewards(collectedClaims) });
      if (failed) {
        notify(`Accepted rewards from ${completed} messages; ${failed} remain unclaimed.`, 'error');
      } else if (completed) {
        notify(`Accepted all rewards from ${completed} messages.`, 'success');
      } else {
        notify('No unclaimed rewards were found.', 'success');
      }
    } catch (e) {
      if (collectedOpenings.length) {
        setOpenings([...new Map(collectedOpenings.map((opening) => [opening.id, opening])).values()]);
      }
      await load();
      refresh();
      void ecoReload.current();
      bumpRef.current();
      setAcceptAllSummary({
        completed,
        failed: Math.max(failed, total - completed),
        rewards: summarizeAcceptedRewards(collectedClaims),
      });
      notify(
        completed
          ? `Accepted rewards from ${completed} messages, but could not load every Inbox page. Retry for the rest.`
          : `Could not load all Inbox pages: ${errText(e)}`,
        'error',
      );
    } finally {
      setAcceptAllProgress(null);
      setBusy(false);
    }
  };
  const markAllRead = async () => {
    if (!data?.unread || markingAllRead) return;
    setMarkingAllRead(true);
    try {
      const result = await markAllInboxRead();
      const markedAt = new Date().toISOString();
      setData(current => current && ({
        ...current,
        unread: Math.max(0, current.unread - result.marked),
        messages: current.messages.map(message => message.read_at ? message : { ...message, read_at: markedAt }),
      }));
      bumpRef.current();
      notify(result.marked ? `${result.marked} unread ${result.marked === 1 ? 'message' : 'messages'} marked as read.` : 'No unread messages to clear.', 'success');
    } catch (e) { notify(errText(e), 'error'); }
    finally { setMarkingAllRead(false); }
  };
  const removeMessage = async (message: InboxMessage) => {
    if (busy || deletingMessageId || deletingMinigameMessages || deletingWeeklyResults) return;
    const hasUnclaimedGifts = message.gifts.length > 0 && !message.claimed_at;
    const warning = hasUnclaimedGifts
      ? ' This message has unclaimed gifts; deleting it removes your access to those gifts. Rewards already claimed stay in your account.'
      : ' Rewards already claimed stay in your account.';
    if (!window.confirm(`Delete “${message.title}” from your Inbox?${warning} This cannot be undone.`)) return;
    setDeletingMessageId(message.id);
    try {
      const result = await deleteInboxMessage(message.id);
      if (!result?.ok) throw new Error('The message could not be deleted.');
      setData((current) => current && ({
        ...current,
        total: Math.max(0, current.total - 1),
        unread: Math.max(0, current.unread - (message.read_at ? 0 : 1)),
        unclaimed: Math.max(0, current.unclaimed - (hasUnclaimedGifts ? 1 : 0)),
        messages: current.messages.filter((item) => item.id !== message.id),
      }));
      setOpenId((current) => current === message.id ? null : current);
      const remaining = Math.max(0, (data?.total ?? 1) - 1);
      const lastPage = Math.max(0, Math.ceil(remaining / PAGE) - 1);
      if (page > lastPage) setPage(lastPage);
      bumpRef.current();
      notify('Message deleted.', 'success');
    } catch (e) {
      notify(`Could not delete the message: ${errText(e)}`, 'error');
    } finally {
      setDeletingMessageId(null);
    }
  };
  const removeAllMinigameMessages = async () => {
    if (busy || deletingMessageId || deletingMinigameMessages || deletingWeeklyResults) return;
    if (!window.confirm('Delete all Decathlon results, Gladiator Pit results, and Care Den level-up notices from your Inbox? This only removes your copies of those messages; it does not change game records, claims, or rewards already applied. This cannot be undone.')) return;
    setDeletingMinigameMessages(true);
    try {
      const result = await deleteMinigameInboxMessages();
      const deleted = Math.max(0, Number(result?.deleted) || 0);
      setPage(0);
      setOpenId(null);
      await loadInbox(0, filter).then(setData);
      bumpRef.current();
      notify(deleted ? `Deleted ${deleted} minigame ${deleted === 1 ? 'message' : 'messages'}.` : 'No minigame messages to delete.', 'success');
    } catch (e) {
      notify(`Could not delete minigame messages: ${errText(e)}`, 'error');
    } finally {
      setDeletingMinigameMessages(false);
    }
  };

  const removeAllWeeklyResults = async () => {
    if (busy || deletingMessageId || deletingMinigameMessages || deletingWeeklyResults) return;
    if (!window.confirm('Delete all weekly minigame messages from your Inbox, including leaderboard notices, prize messages, and consolation gifts? This removes only your copies. Unclaimed rewards in those messages will no longer be claimable; rewards already claimed stay on your account. This cannot be undone.')) return;
    setDeletingWeeklyResults(true);
    try {
      const result = await deleteMinigameWeeklyResults();
      const deleted = Math.max(0, Number(result?.deleted) || 0);
      setPage(0);
      setOpenId(null);
      await loadInbox(0, filter).then(setData);
      bumpRef.current();
      notify(deleted ? `Deleted ${deleted} weekly minigame ${deleted === 1 ? 'message' : 'messages'}.` : 'No weekly minigame messages to delete.', 'success');
    } catch (e) {
      notify(`Could not delete weekly minigame messages: ${errText(e)}`, 'error');
    } finally {
      setDeletingWeeklyResults(false);
    }
  };

  const changeFilter = (value: InboxFilter) => {
    setFilter(value);
    setPage(0);
    setOpenId(null);
    setData(null);
    setLoading(true);
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  return <div className="page-wrap" data-testid="page-inbox">
    {compose && <FriendMessageComposer recipient={compose === 'new' ? undefined : compose}
      onClose={() => setCompose(null)} onSent={() => { setCompose(null); notify('Private message sent.', 'success'); }} />}
    <div className="page-heading"><div><div className="eyebrow">Field post · {data ? `${data.unread} unread · ${data.unclaimed} unclaimed${filter === 'bfa_grade_results' ? ' · BFA results only' : ''}` : 'loading'}</div><h1>Inbox</h1><p className="subhead">Private messages from friends, plus messages and gifts from the Beast Fusion team. Gifts are claimed once and saved to your account.</p></div>
      <div className="inbox-heading-actions">
        <label className="inbox-filter">
          <span>Show</span>
          <select value={filter} onChange={event => changeFilter(event.target.value as InboxFilter)}
            disabled={deletingMinigameMessages || deletingWeeklyResults}
            aria-label="Filter Inbox messages" data-testid="select-inbox-filter">
            <option value="all">All messages</option>
            <option value="bfa_grade_results">BFA graded results only</option>
          </select>
        </label>
        <button type="button" className="btn secondary" onClick={() => setCompose('new')} data-testid="button-new-friend-message"><Mail size={15} />Message a friend</button>
        <button type="button" className="btn secondary inbox-delete-minigame" disabled={busy || !!deletingMessageId || deletingMinigameMessages || deletingWeeklyResults}
          onClick={() => void removeAllMinigameMessages()} data-testid="button-delete-minigame-inbox">
          <Trash2 size={15} />{deletingMinigameMessages ? 'Deleting…' : 'Delete minigame messages'}
        </button>
        <button type="button" className="btn secondary inbox-delete-minigame" disabled={busy || !!deletingMessageId || deletingMinigameMessages || deletingWeeklyResults}
          onClick={() => void removeAllWeeklyResults()} data-testid="button-delete-weekly-minigame-inbox">
          <Trash2 size={15} />{deletingWeeklyResults ? 'Deleting…' : 'Delete weekly results'}
        </button>
        {filter === 'all' && !!data?.unclaimed && <button type="button" className="btn secondary" disabled={busy || markingAllRead}
          onClick={() => void acceptAllRewards()} data-testid="button-accept-all-inbox-rewards">
          <Gift size={15} />{acceptAllProgress ? `Accepting ${acceptAllProgress.done}/${acceptAllProgress.total}…` : 'Accept all Rewards'}
        </button>}
        {filter === 'all' && <button className="btn secondary" disabled={!data?.unread || markingAllRead} onClick={() => void markAllRead()} data-testid="button-mark-all-inbox-read"><CheckCheck size={15} />{markingAllRead ? 'Clearing…' : 'Mark all read'}</button>}
        <button className="btn secondary" onClick={() => { setLoading(true); void load(); }} data-testid="button-refresh-inbox"><RefreshCw size={15} /> Refresh</button>
      </div></div>
    <PhoneInboxSetup userId={userId} />
    {adminStatus.admin && <section className="panel inbox-custom-review" data-testid="panel-inbox-custom-card-review">
      <div className="section-head" style={{ marginTop: 0 }}>
        <h2>Custom-card proposals{customProposals.length ? ` · ${customProposals.length}` : ''}</h2>
        <button className="btn secondary" type="button" disabled={customProposalsLoading || !!reviewingCustomProposal}
          onClick={() => void loadCustomProposals()} data-testid="button-refresh-inbox-custom-proposals">
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      <p className="row-sub">Review pending player submissions here. Approval creates the card under its owner and follows the existing public or exclusive setting.</p>
      {customProposalsError
        ? <div className="notice error" role="alert" data-testid="error-inbox-custom-proposals">
            Could not load proposals: {customProposalsError}
            <button type="button" className="text-link eco-linkbtn" onClick={() => void loadCustomProposals()}>Retry</button>
          </div>
        : customProposalsLoading && !customProposals.length
          ? <div className="loading-shimmer" style={{ height: 56 }} />
          : !customProposals.length
            ? <p className="row-sub" data-testid="text-inbox-custom-proposals-empty">No pending custom-card proposals.</p>
            : <div className="inbox-custom-review-list">{customProposals.map((request) => {
                const source = request.source === 'level' ? 'Level reward'
                  : request.source === 'raffle' ? 'Raffle reward'
                    : request.source === 'raid' ? 'Weekly raid reward'
                      : request.source === 'paid' ? 'Store voucher'
                        : request.source === 'coin_shop' ? 'Shop voucher'
                          : request.month || 'Simple Mode reward';
                const ability = COMPLEX_ABILITIES.find((item) => item.id === request.complex_ability_id);
                return <article className="inbox-custom-review-item" key={request.id} data-testid={`card-inbox-custom-proposal-${request.id}`}>
                  <InboxCustomProposalArt request={request} />
                  <div className="inbox-custom-review-copy">
                    <div className="row-title">{request.name || 'Untitled custom card'}</div>
                    <div className="row-sub">{request.username || request.user_id} · {source} · {request.rarity || 'mythical'} · power {request.power ?? '—'}</div>
                    <div className="row-sub">{[request.element, request.secondary_element, request.tertiary_element].filter(Boolean).join(' / ')} · {request.is_public ? 'Public rewards and shared catalog' : 'Exclusive to creator'}</div>
                    {request.description && <p className="inbox-custom-review-description">{request.description}</p>}
                    {request.complex_ability_id && <div className="row-sub"><strong>Complex Mode · {request.complex_ability_id === 'none' ? 'No ability' : ability?.name ?? request.complex_ability_id}</strong>{request.complex_ability_id === 'none' ? ' — This card has no Complex Mode ability.' : ability?.description ? ` — ${ability.description}` : ''}</div>}
                    <button className="btn" type="button" disabled={!!reviewingCustomProposal}
                      onClick={() => void approveCustomProposal(request)}
                      data-testid={`button-inbox-custom-proposal-approve-${request.id}`}>
                      <ShieldCheck size={15} />
                      {reviewingCustomProposal === request.id ? 'Approving…' : 'Approve proposal'}
                    </button>
                  </div>
                </article>;
              })}</div>}
    </section>}
    {adminStatus.admin && <AdminComplexAbilityRequests notify={notify} />}
    {error && <div className="notice error" role="alert" data-testid="error-inbox">Inbox failed to load: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}
    {acceptAllSummary && <section className="panel inbox-claim-summary" role="status" aria-live="polite" data-testid="panel-inbox-claim-summary">
      <div className="eyebrow">Rewards accepted · {acceptAllSummary.completed} {acceptAllSummary.completed === 1 ? 'message' : 'messages'}</div>
      {acceptAllSummary.rewards.length
        ? <ul>{acceptAllSummary.rewards.map((reward, index) => <li key={`${reward}-${index}`} data-testid={`text-inbox-accepted-reward-${index}`}>{reward}</li>)}</ul>
        : <p className="row-sub">The accepted rewards were added to your account.</p>}
      {acceptAllSummary.failed > 0 && <p className="row-sub" data-testid="text-inbox-claim-summary-pending">
        {acceptAllSummary.failed} {acceptAllSummary.failed === 1 ? 'message remains' : 'messages remain'} unclaimed. Retry to claim those rewards.
      </p>}
    </section>}

    {msg ? <section className="panel" data-testid="panel-inbox-detail">
      <div className="inbox-detail-actions">
        <button className="btn ghost" onClick={() => setOpenId(null)} data-testid="button-inbox-back"><ArrowLeft size={15} />{filter === 'bfa_grade_results' ? ' BFA results' : ' All messages'}</button>
        <button type="button" className="btn secondary inbox-delete-message" disabled={busy || deletingMessageId === msg.id || deletingMinigameMessages || deletingWeeklyResults}
          onClick={() => void removeMessage(msg)} data-testid={`button-delete-inbox-${msg.id}`}>
          <Trash2 size={15} />{deletingMessageId === msg.id ? 'Deleting…' : 'Delete message'}
        </button>
      </div>
      <div className="eyebrow inbox-detail-meta" style={{ marginTop: 14 }}>{msg.sender_name} · {new Date(msg.sent_at).toLocaleString()}{msg.audience === 'all' ? ' · to all players' : ''}</div>
      <h2 data-testid="text-inbox-title">{msg.title}</h2>
      {msg.friend_sender_id && <div className="eyebrow" style={{ marginBottom: 10 }}>Private message · Friends</div>}
      {msg.friend_sender_id && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <Link className="btn secondary" href={`/players/${msg.friend_sender_id}`}>View sender profile</Link>
        <button type="button" className="btn secondary" data-testid="button-reply-friend-message"
          onClick={() => setCompose({ id: msg.friend_sender_id!, name: msg.sender_name })}><Mail size={15} />Reply</button>
      </div>}
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} data-testid="text-inbox-body">{renderInboxBody(msg.body)}</p>
      {msg.bfa_grade_result && <InboxBfaGradeResultPreview result={msg.bfa_grade_result} cards={cards} />}
      {showGladiatorResult && gladiatorResult && <section className="inbox-gladiator-result" data-testid="panel-inbox-gladiator-result">
        <div className="inbox-gladiator-result-title"><Swords size={16} />Fight result</div>
        <div className="inbox-gladiator-fighters">
          {[gladiatorResult.fighter_a, gladiatorResult.fighter_b].map((fighter) => {
            const won = fighter.identity === gladiatorResult.winner_identity;
            const details = [fighter.rarity, fighter.element].filter(Boolean).join(' · ');
            return <article key={fighter.identity} className={`inbox-gladiator-fighter${won ? ' is-winner' : ' is-loser'}`} data-testid={`card-inbox-gladiator-${won ? 'winner' : 'loser'}`}>
              <RaidArt path={publicPitArt(fighter.image_path)} label={fighter.name} small testId={`img-inbox-gladiator-${won ? 'winner' : 'loser'}`} />
              <div className="inbox-gladiator-fighter-copy">
                <span className="inbox-gladiator-outcome">{won ? 'Winner' : 'Loser'}</span>
                <strong>{fighter.name}</strong>
                {details && <small>{details}</small>}
                {typeof fighter.power === 'number' && <small>Power {fighter.power}</small>}
              </div>
            </article>;
          })}
        </div>
      </section>}
      {destination && <Link href={destination} className="btn secondary" data-testid="link-inbox-action">{actionLabel(destination)} <ArrowRight size={14} /></Link>}
      {msg.gifts.length > 0 && <div className="soft-panel" style={{ marginTop: 14 }}>
        <div className="eyebrow"><Gift size={13} /> {msg.claimed_at ? `Claimed ${new Date(msg.claimed_at).toLocaleString()}` : 'Gifts attached'}</div>
        <ul style={{ margin: '8px 0', paddingLeft: 18 }}>{(msg.rewards?.gifts ?? msg.gifts).map((g, i) => <li key={i} data-testid={`text-gift-${i}`}>{g.kind === 'fusion_cells' && <FusionCellIcon size={16} />}{g.kind === 'medals' && <Medal size={16} aria-hidden="true" />}{g.kind === 'gems' && <Gem size={16} aria-hidden="true" />} {giftText(g)}</li>)}</ul>
        {msg.gifts.some((g) => g.kind === 'avatar_cosmetic' && g.key === 'birthday-party-hat') && <p className="row-sub" data-testid="text-birthday-gift-help">The Birthday Party Hat can be equipped in Settings. Your cake sticker and animated confetti border are in your card cosmetics.</p>}
        <InboxCardRewards message={msg} cards={cards} />
        {msg.rewards && msg.gifts.filter((gift) => gift.kind === 'raid_variant' && gift.key).map((gift, i) =>
          <VariantAwardPreview key={`${gift.key}-${i}`} variantId={gift.key} label={gift.name} testId={`inbox-raid-variant-preview-${i}`} />)}
        {msg.rewards && msg.gifts.filter((gift) => gift.kind === 'variant' && gift.key).map((gift, i) =>
          <VariantAwardPreview key={`${gift.key}-${i}`} variantId={gift.key} label={gift.name} testId={`inbox-admin-variant-preview-${i}`} />)}
        {msg.gifts.some(g => g.kind === 'crate') && (!msg.claimed_at || !!msg.rewards?.stored_crates?.length) && <p className="row-sub" data-testid="text-gift-stored-crates">
          {msg.claimed_at ? 'Your gifted crates are saved unopened.' : 'Crate gifts are saved unopened when you claim.'}{' '}
          Open them in <Link href="/collection" className="text-link">Collection → Crates</Link>.
        </p>}
        {msg.gifts.some((g) => g.kind === 'raid_variant') && <p className="row-sub" data-testid="text-gift-raid-variant">Boss raid reward: an event-exclusive variant, the same for every qualifier. Claiming adds the variant to your collection, not its parent card. <Link href={destination?.startsWith('/raid') ? destination : '/raid'} className="text-link">View this raid</Link></p>}
         {msg.gifts.some((g) => g.kind === 'custom_voucher') && <p className="row-sub" data-testid="text-gift-custom-voucher">Your custom-card voucher is already added to your account. Use it to submit a card proposal for admin review in <Link href="/ranked#custom-card" className="text-link">Simple Mode</Link>.</p>}
        {msg.gifts.some((g) => g.kind === 'blessed_crate') && <p className="row-sub" data-testid="text-gift-blessed-crate">Blessed Crate added to your sealed-crate balance. Open it in the <Link href="/bible" className="text-link">Bible Hub</Link>.</p>}
        {msg.gifts.some((g) => g.kind === 'youknow_mythic') && <div className="ykl-gift-note" data-testid="text-gift-youknow-mythic"><Trophy size={15} /><p className="row-sub" style={{ margin: 0 }}>YouKnow weekly prize. Each Mythic is drawn at random, with equal chance, from the Mythical animals eligible at the moment you claim. Duplicates are possible. If no Mythic is eligible, this claim stays pending until one is; there are no substitutions. <Link href="/minigames/youknow-leaderboard" className="text-link" data-testid="link-gift-youknow-leaderboard">View weekly leaderboard</Link></p></div>}
        {msg.gifts.some(g => g.kind === 'minigame_weekly_mythic') && <div className="ykl-gift-note" data-testid="text-gift-minigame-weekly"><Trophy size={15} /><p className="row-sub" style={{ margin: 0 }}>{weeklyBoard?.name ?? 'Minigame'} weekly prize. Each Mythic is chosen with equal chance from currently eligible Mythical animals when claimed. Duplicates are possible. If none are eligible, your entire claim stays pending. <Link href={weeklyBoardLink} className="text-link">View weekly leaderboard</Link></p></div>}
        {msg.gifts.some(g => g.kind === 'minigame_weekly_unowned_card') && <div className="ykl-gift-note" data-testid="text-gift-weekly-unowned-card"><Trophy size={15} /><p className="row-sub" style={{ margin: 0 }}>{weeklyBoard?.name ?? 'Minigame'} weekly reward. One random active, non-exclusive animal card you do not own is selected when you claim. If none are available, the full reward stays pending. <Link href={weeklyBoardLink} className="text-link">View weekly leaderboard</Link></p></div>}
        {msg.gifts.some(g => g.kind === 'minigame_league_card') && <div className="ykl-gift-note" data-testid="text-gift-minigame-league-card"><Trophy size={15} /><p className="row-sub" style={{ margin: 0 }}>Monthly league card reward. A random card of the listed rarity is selected from the currently eligible catalog when you claim. Duplicates are possible; if no card is eligible, this Inbox claim stays pending. <Link href="/minigames" className="text-link">View monthly leagues</Link></p></div>}
        {msg.gifts.some(g => g.kind === 'minigame_league_variant') && <div className="ykl-gift-note" data-testid="text-gift-minigame-league-variant"><Trophy size={15} /><p className="row-sub" style={{ margin: 0 }}>Monthly Eternal bonus. You receive a random eligible undiscovered variant, or a Variant Token if none are available. <Link href="/minigames" className="text-link">View monthly leagues</Link></p></div>}
        {msg.rewards?.league_reward && <div className="ykl-awarded" data-testid="panel-minigame-league-reward">
          <div className="eyebrow">Monthly league reward claimed</div>
          {msg.rewards.league_reward.kind === 'card' && <p><strong>{msg.rewards.league_reward.card?.name ?? 'Random rarity card'}</strong> <span className="row-sub">{msg.rewards.league_reward.rarity}</span></p>}
          {msg.rewards.league_reward.kind === 'variant' && <>
            <p><strong>{msg.rewards.league_reward.variant?.parent_name ?? 'Card'} · {msg.rewards.league_reward.variant?.label ?? 'Variant'}</strong></p>
            {msg.rewards.league_reward.card
              ? <VariantAwardPreview item={msg.rewards.league_reward.card} label={msg.rewards.league_reward.variant?.label} testId="inbox-league-variant-preview" />
              : msg.rewards.league_reward.variant && <VariantAwardPreview variant={msg.rewards.league_reward.variant} testId="inbox-league-variant-preview" />}
          </>}
          {msg.rewards.league_reward.kind === 'variant_token' && <p><strong>Variant Token</strong> <span className="row-sub">No eligible variant was available.</span></p>}
          <Link href="/collection" className="btn secondary">View collection <ArrowRight size={14} /></Link>
        </div>}
        {msg.rewards?.shop_items?.length ? <div className="ykl-awarded" data-testid="panel-inbox-shop-gifts">
          <div className="eyebrow">Shop support gift claimed</div>
          <ul style={{ margin: '8px 0', paddingLeft: 18 }}>{msg.rewards.shop_items.map((item, i) =>
            <li key={`${item.sku}-${i}`} data-testid={`text-shop-gift-result-${i}`}>
              <strong>{item.name}</strong> · {shopGrantDetail(item.result)}
            </li>)}</ul>
          <Link href="/store" className="text-link">Open the shop</Link>
        </div> : null}
          {(msg.rewards?.mythic_cards?.length ?? 0) > 0 && <div className="ykl-awarded" data-testid="list-youknow-mythics"><div className="eyebrow">Mythics awarded</div><ul>{msg.rewards!.mythic_cards!.map((c, i) => <li key={`${c.id}-${i}`} data-testid={`text-mythic-${i}`}><strong>{c.name}</strong> <span className="row-sub">{c.rarity}{c.copies && c.copies > 1 ? ` · you now own ${c.copies}` : ''}</span></li>)}</ul><Link href="/collection" className="btn secondary" data-testid="link-mythic-collection">Open collection <ArrowRight size={14} /></Link></div>}
        {msg.gifts.some((g) => g.kind === 'crate') && <p className="row-sub">Crates are free and use the current crate reward odds. <Link href="/odds" className="text-link">View loot odds</Link></p>}
        {!msg.claimed_at ? <button className="btn" disabled={busy} onClick={() => void claim(msg)} data-testid="button-claim-gifts">{busy ? 'Claiming…' : 'Claim gifts'}</button>
          : msg.rewards?.openings?.length ? <button className="btn secondary" onClick={() => setOpenings(msg.rewards!.openings)} data-testid="button-reopen-crates"><Package size={15} /> View crate contents</button> : null}
      </div>}
    </section>
      : loading && !data ? <div className="grid"><div className="loading-shimmer" /><div className="loading-shimmer" /></div>
      : data && !data.messages.length ? <div className="empty-state"><div className="empty-mark"><InboxIcon size={23} /></div><h3>{filter === 'bfa_grade_results' ? 'No BFA grading results' : 'Nothing in the post'}</h3><p>{filter === 'bfa_grade_results' ? 'Completed grading and regrading results will appear here.' : 'Announcements and gifts will land here.'}</p></div>
      : data && <section className="panel inbox-message-list" data-testid="list-inbox">{data.messages.map((m) => <div className="inbox-message-entry" key={m.id}>
        <button type="button" className={`eco-row eco-open inbox-message${m.read_at ? '' : ' is-unread'}`} onClick={() => void open(m)} data-testid={`row-inbox-${m.id}`} style={{ width: '100%', textAlign: 'left', fontWeight: m.read_at ? 400 : 700 }} data-unread={!m.read_at}>
          {m.read_at ? <MailOpen size={16} /> : <Mail size={16} />}
          <div className="row-main"><div className="row-title">{m.title}</div><div className="row-sub">{m.sender_name} · {new Date(m.sent_at).toLocaleDateString()}{m.gifts.length ? (m.claimed_at ? ' · gifts claimed' : ' · gifts to claim') : ''}</div></div>
          {m.gifts.length > 0 && !m.claimed_at && <Gift size={15} />}<ArrowRight size={14} />
        </button>
        <button type="button" className="btn ghost inbox-delete-message" disabled={busy || deletingMessageId === m.id || deletingMinigameMessages || deletingWeeklyResults}
          onClick={() => void removeMessage(m)} aria-label={`Delete ${m.title}`} title="Delete message" data-testid={`button-delete-inbox-${m.id}`}>
          {deletingMessageId === m.id ? <RefreshCw size={15} className="inbox-delete-spinner" /> : <Trash2 size={15} />}
          <span>{deletingMessageId === m.id ? 'Deleting…' : 'Delete'}</span>
        </button>
      </div>)}
        {pages > 1 && <div className="mg-actions" style={{ marginTop: 12 }}>
          <button className="btn secondary" disabled={page === 0} onClick={() => setPage(page - 1)} data-testid="button-inbox-prev">Previous</button>
          <span className="row-sub">Page {page + 1} of {pages}</span>
          <button className="btn secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} data-testid="button-inbox-next">Next</button></div>}
      </section>}
    {openings.length > 0 && <CrateOpeningDialog key={openings.map((o) => o.id).join('|')} openings={openings} initialMode="tap" names={names} allowPackMode onClose={() => setOpenings([])} />}
  </div>;
}
