import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { BookOpen, LoaderCircle, Sparkles, Star, X } from 'lucide-react';
import { DEVOTIONAL_PROGRESS_EVENT, completeAiDevotional, completeDevotional, listDevotionals, randomDevotional, readDevotional, type Devotional, type DevotionalCompletion, type DevotionalPage, type DevotionalSort } from '@/lib/devotionals-db';
import { aiDevotionalStatus, createAiDevotional, submitAiDevotional, type AIDevotionalStatus, type GeneratedBibleDevotional } from '@/lib/bible-db';
import { BibleFullscreen } from './bible-fullscreen';
import { DevotionalText } from './devotional-text';
import { DevotionalEnd } from './devotional-end';
import { DevotionalProgress } from './devotional-progress';

function untilNextEasternMidnight(now = Date.now()): number {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const currentDate = date.format(now);
  let low = now, high = now + 26 * 60 * 60 * 1000;
  while (high - low > 1000) {
    const mid = Math.floor((low + high) / 2);
    if (date.format(mid) === currentDate) low = mid;
    else high = mid;
  }
  return Math.max(1000, high - now);
}

const AI_DEVOTIONAL_PROMPT_HIDDEN_KEY = 'bf:ai-devotional-prompt-hidden';
// Keep the feature implementation and existing player data intact while the generator is hidden from the Hub.
const SHOW_AI_DEVOTIONALS = false;
function aiDevotionalPromptHidden(userId: string) {
  try { return localStorage.getItem(`${AI_DEVOTIONAL_PROMPT_HIDDEN_KEY}:${userId}`) === 'true'; }
  catch { return false; }
}

function GeneratedParagraphs({ text }: { text: string }) {
  return <>{text.split(/\n\s*\n/).map((paragraph, index) =>
    <p key={index}>{paragraph.trim()}</p>)}</>;
}

export function BibleDevotionals({ userId, sessionId, onReady, rewards, onReward }: { userId: string; sessionId: string; onReady: (ready: boolean) => void; rewards: ReactNode; onReward: () => void }) {
  const [search, setSearch] = useState(''), [query, setQuery] = useState(''), [page, setPage] = useState(0);
  const [author, setAuthor] = useState<string | null>(null), [showAuthorPicker, setShowAuthorPicker] = useState(true);
  const [sort, setSort] = useState<DevotionalSort>('recent');
  const [list, setList] = useState<DevotionalPage | null>(null), [listBusy, setListBusy] = useState(false), [listError, setListError] = useState('');
  const [doc, setDoc] = useState<Devotional | null>(null), [selectedId, setSelectedId] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [generated, setGenerated] = useState<GeneratedBibleDevotional | null>(null), [createError, setCreateError] = useState('');
  const [submission, setSubmission] = useState<{
    devotionalId: string; busy: boolean; status?: 'pending' | 'approved' | 'rejected';
    alreadySubmitted?: boolean; error?: string;
  } | null>(null);
  const [aiStatus, setAiStatus] = useState<AIDevotionalStatus | null>(null), [aiStatusError, setAiStatusError] = useState('');
  const [busyMessage, setBusyMessage] = useState('Opening devotional… Reading time is paused until the text loads.');
  const sequence = useRef(0), listSequence = useRef(0), submittingDevotional = useRef(false);
  const alive = useRef(true), finishing = useRef(new Set<string>()), readerRegion = useRef<HTMLDivElement>(null);
  const [promptVisibilityUserId, setPromptVisibilityUserId] = useState(userId);
  const [promptHidden, setPromptHidden] = useState(() => aiDevotionalPromptHidden(userId));
  const [promptPreferenceError, setPromptPreferenceError] = useState('');
  const promptIsHidden = promptVisibilityUserId === userId && promptHidden;
  const [completion, setCompletion] = useState<Record<string, { busy: boolean; error?: string; receipt?: DevotionalCompletion }>>({});
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setPromptVisibilityUserId(userId);
    setPromptHidden(aiDevotionalPromptHidden(userId));
    setPromptPreferenceError('');
  }, [userId]);
  function changePromptVisibility(hidden: boolean) {
    try {
      const key = `${AI_DEVOTIONAL_PROMPT_HIDDEN_KEY}:${userId}`;
      if (hidden) localStorage.setItem(key, 'true');
      else localStorage.removeItem(key);
      setPromptVisibilityUserId(userId);
      setPromptHidden(hidden);
      setPromptPreferenceError('');
    } catch {
      setPromptPreferenceError('Could not save this preference in browser storage. Check your browser settings and try again.');
    }
  }
  const loadAiStatus = useCallback(async () => {
    try {
      const next = await aiDevotionalStatus();
      if (alive.current) { setAiStatus(next); setAiStatusError(''); }
      return next;
    } catch (e) {
      if (alive.current) setAiStatusError(playerErrorMessage(e, 'Could not check today’s devotional availability.'));
      return null;
    }
  }, []);
  const load = useCallback(async () => {
    const request = ++listSequence.current; setListBusy(true); setListError('');
    try { const next = await listDevotionals(query, page, false, { author, sort }); if (request === listSequence.current) setList(next); }
    catch (e) { if (request === listSequence.current) setListError(playerErrorMessage(e, 'Could not load devotionals.')); }
    finally { if (request === listSequence.current) setListBusy(false); }
  }, [query, page, author, sort]);
  useEffect(() => { void load(); return () => { listSequence.current++; }; }, [load]);
  useEffect(() => {
    const focus = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = window.setInterval(() => void load(), 300_000);
    document.addEventListener('visibilitychange', focus);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', focus); };
  }, [load]);
  useEffect(() => {
    if (!SHOW_AI_DEVOTIONALS) return;
    const refresh = () => { if (document.visibilityState === 'visible') void loadAiStatus(); };
    void loadAiStatus();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [loadAiStatus]);
  useEffect(() => {
    if (!SHOW_AI_DEVOTIONALS || !aiStatus || aiStatus.can_generate) return;
    const untilMidnight = untilNextEasternMidnight();
    const delay = aiStatus.generating ? Math.min(120_000, untilMidnight) : untilMidnight;
    const timer = window.setTimeout(() => { void loadAiStatus(); }, delay);
    return () => window.clearTimeout(timer);
  }, [aiStatus?.can_generate, aiStatus?.generating, aiStatus?.eastern_date, loadAiStatus]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; onReady(false); }; }, [onReady]);
  useEffect(() => {
    if (!doc && !generated) return;
    const frame = requestAnimationFrame(() => readerRegion.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [doc?.id, doc?.reading_token, generated?.request_id]);
  async function open(id?: string) {
    const request = ++sequence.current; setSelectedId(id ?? ''); setDoc(null); setGenerated(null); setSubmission(null); setBusy(true); setBusyMessage('Opening devotional… Reading time is paused until the text loads.'); setError(''); setCreateError(''); setNotice(''); onReady(false);
    try {
      const next = id ? await readDevotional(id, sessionId) : (await randomDevotional(sessionId)).devotional;
      if (request === sequence.current) {
        setDoc(next); if (!next) setNotice('No published devotionals are available yet.');
        onReady(!!next?.body.trim());
      }
    }
    catch (e) { if (request === sequence.current) setError(playerErrorMessage(e, 'Could not open this devotional.')); }
    finally { if (request === sequence.current) setBusy(false); }
  }
  async function createWithAi() {
    const request = ++sequence.current;
    setDoc(null); setGenerated(null); setSubmission(null); setSelectedId('');
    setBusy(true); setBusyMessage('Creating your devotional… Reading time is paused until it is ready.');
    setError(''); setCreateError(''); setNotice(''); onReady(false);
    try {
      const next = await createAiDevotional(crypto.randomUUID(), sessionId);
      if (request === sequence.current) {
        setGenerated(next);
        setAiStatus({
          is_admin: next.is_admin, generating: false,
          can_generate: next.can_generate, eastern_date: next.eastern_date,
        });
        setAiStatusError('');
        onReady(!!next.reflection.trim() && !!next.prayer.trim());
      }
    } catch (e) {
      if (request === sequence.current) {
        setCreateError(playerErrorMessage(e, 'Could not create a devotional. Please try again.'));
        void loadAiStatus();
      }
    } finally {
      if (request === sequence.current) setBusy(false);
    }
  }
  async function submitGenerated() {
    if (!generated || submittingDevotional.current) return;
    submittingDevotional.current = true;
    setSubmission({ devotionalId: generated.id, busy: true });
    try {
      const receipt = await submitAiDevotional(generated.request_id, generated.id);
      setSubmission({
        devotionalId: generated.id, busy: false, status: receipt.status,
        alreadySubmitted: receipt.already_submitted,
      });
    } catch (e) {
      setSubmission({
        devotionalId: generated.id, busy: false,
        error: playerErrorMessage(e, 'Could not submit this devotional for review. Please try again.'),
      });
    } finally {
      submittingDevotional.current = false;
    }
  }
  async function finish(target: Devotional | GeneratedBibleDevotional) {
    if (target.completed_at || finishing.current.has(target.id) || completion[target.id]?.receipt) return;
    finishing.current.add(target.id); setCompletion(current => ({ ...current, [target.id]: { busy: true } }));
    try {
      if (!target.reading_token) throw new Error('Completion rewards are temporarily unavailable. Close and reopen this devotional to try again.');
      const receipt = 'request_id' in target
        ? await completeAiDevotional(target.id, target.reading_token, sessionId)
        : await completeDevotional(target, sessionId);
      if (!alive.current) return;
      setCompletion(current => ({ ...current, [target.id]: { busy: false, receipt } }));
      setDoc(current => current?.id === target.id ? { ...current, completed_at: receipt.completed_at } : current);
      setGenerated(current => current?.id === target.id ? { ...current, completed_at: receipt.completed_at } : current);
      onReward();
      window.dispatchEvent(new Event(DEVOTIONAL_PROGRESS_EVENT)); void load();
    } catch (e) {
      if (alive.current) setCompletion(current => ({ ...current, [target.id]: { busy: false, error: playerErrorMessage(e, 'Could not record completion. Retry safely; a devotional rewards you only once.') } }));
    } finally { finishing.current.delete(target.id); }
  }
  return <div className="devotional-library devotional-shell" data-testid="bible-devotionals">
    <section className="bible-card" style={{ padding: 18 }}>
      <h2>Devotional library</h2><p>Reflections and deeper studies written by the game’s admins. Reading a published devotional counts toward the same reading timer, daily streak and rewards as Bible reading.</p>
      <button type="button" className="btn" disabled={busy} onClick={() => void open()} data-testid="button-random-devotional">Read a random devotional</button>
      <p className="devotional-privacy">Random selection picks an unread devotional when available. Rereading is always welcome.</p>
      {SHOW_AI_DEVOTIONALS && (promptIsHidden ? <div className="ai-devotional-prompt-hidden">
        <p>AI devotional generator is hidden on this device for this account.</p>
        <button type="button" className="btn secondary" onClick={() => changePromptVisibility(false)}
          data-testid="button-show-ai-devotional-prompt">
          Show generator
        </button>
        {promptPreferenceError && <p className="notice error" role="alert">{promptPreferenceError}</p>}
      </div> : <section id="ai-devotional-create-panel" className="ai-devotional-create" aria-labelledby="ai-devotional-create-title">
        <div className="ai-devotional-create-heading">
          <div className="ai-devotional-create-title"><Sparkles size={20} aria-hidden="true" /><h3 id="ai-devotional-create-title">Create a devotional</h3></div>
          <button type="button" className="ai-devotional-hide" onClick={() => changePromptVisibility(true)}
            aria-label="Hide devotional generator" title="Hide this panel on this device" data-testid="button-hide-ai-devotional-prompt">
            <X size={16} aria-hidden="true" /><span>Hide</span>
          </button>
        </div>
        {promptPreferenceError && <p className="notice error" role="alert">{promptPreferenceError}</p>}
        <p>Cloudflare AI pairs an exact NIV verse with a sourced historical account, an in-depth reflection, a Christ-centered resolution, two questions for prayerful reflection, and a closing prayer. Generated text is temporary. Read to the bottom to earn 1,000 Coins and 1,000 Account XP once for that devotional. Players may create one per Eastern day without a pack; the 30 Day Devotional Generator Pack grants up to 10 generation credits per day, with unused credits carrying over up to 300 total.</p>
        {!aiStatus?.is_admin && aiStatus?.pack_active && <p className="devotional-pack-status" data-testid="status-devotional-pack-credits">
          {aiStatus.pack_credits ?? 0} pack {aiStatus.pack_credits === 1 ? 'credit' : 'credits'} available. Up to 10 credits are added each Eastern day and unused credits carry over
          {aiStatus.pack_expires_at ? ` until ${new Date(aiStatus.pack_expires_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })} Eastern.` : '.'}
        </p>}
        {aiStatusError && <p className="notice error" role="alert">{aiStatusError}</p>}
        {aiStatus?.generating && !aiStatus.is_admin && <p role="status">A devotional is already being created. Please wait a moment.</p>}
        {aiStatus && !aiStatus.can_generate && !aiStatus.generating && (aiStatus.pack_active
          ? <p role="status">{aiStatus.pack_next_credit_at
            ? `No pack credits are available right now. The next 10 credits arrive ${new Date(aiStatus.pack_next_credit_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })} Eastern.`
            : 'This pass has no unused credits remaining. Any unused credits expire at the end of Day 30.'}</p>
          : <p role="status">You’ve created today’s AI devotional. You can create another after midnight Eastern.</p>)}
        <button type="button" className="btn" disabled={busy || (!!aiStatus && !aiStatus.can_generate)} onClick={() => void createWithAi()} data-testid="button-create-ai-devotional">
          {busy && busyMessage.startsWith('Creating') ? <LoaderCircle size={17} className="ai-devotional-spinner" aria-hidden="true" /> : <Sparkles size={17} aria-hidden="true" />}
          {busy && busyMessage.startsWith('Creating') ? 'Creating devotional…' : 'Create a devotional'}
        </button>
        {createError && <div className="notice error" role="alert" data-testid="status-ai-devotional-error">
          {createError}
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void createWithAi()}>Try again</button>
        </div>}
      </section>)}
      <form className="devotional-toolbar" onSubmit={e => { e.preventDefault(); setPage(0); setAuthor(null); setShowAuthorPicker(true); setQuery(search.trim()); }}>
        <input className="input" placeholder="Search devotional titles" aria-label="Search devotionals" maxLength={160} value={search} onChange={e => setSearch(e.target.value)} />
        <button className="btn secondary">Search</button><button className="btn secondary" type="button" disabled={listBusy} onClick={() => void load()}>Refresh</button>
        <label className="devotional-sort">Sort devotionals
          <select className="input" value={sort} disabled={listBusy} onChange={event => { setPage(0); setSort(event.target.value as DevotionalSort); }}>
            <option value="recent">Most recent</option><option value="oldest">Oldest</option>
            <option value="alphabetical">A–Z</option><option value="unread">Unread only</option>
          </select>
        </label>
      </form>
      {listBusy && !list && <p role="status">Loading devotionals…</p>}
      {listError && <div className="notice error" role="alert">{listError}<button className="btn secondary" onClick={() => void load()}>Retry</button></div>}
      {showAuthorPicker ? <section aria-label="Devotional authors">
        <h3>Available devotionals</h3>
        <p>Select an author to view their available devotionals, or choose All authors to browse them together.</p>
        <div className="devotional-author-list">
          <button type="button" className="btn devotional-author-choice" key="all-authors"
            aria-pressed="false" disabled={listBusy} onClick={() => { setPage(0); setAuthor(null); setShowAuthorPicker(false); }}
            data-testid="button-devotional-all-authors">
            All authors
          </button>
          {list?.authors.map(name => <button type="button" className="btn secondary devotional-author-choice" key={name}
            aria-pressed="false" disabled={listBusy} onClick={() => { setPage(0); setAuthor(name); setShowAuthorPicker(false); }}
            data-testid="button-devotional-author">
            {name}
          </button>)}
        </div>
        {list && !list.authors.length && <p>{query ? 'No authors have devotionals matching this title.' : 'No published devotionals are available yet.'}</p>}
      </section> : <section aria-label={`${author ?? 'All authors'} devotionals`}>
        <div className="devotional-author-heading">
          <button type="button" className="btn secondary" disabled={listBusy}
            onClick={() => { setPage(0); setAuthor(null); setShowAuthorPicker(true); }}>Choose an author</button>
          <h3>{author ?? 'All authors'}</h3>
        </div>
        <p>Seven devotionals are shown per page.</p>
      </section>}
      <div className="devotional-entries" style={{ marginBlock: 14 }}>
        {!showAuthorPicker && list?.entries.map(entry => {
          const completed = !!entry.completed_at || !!completion[entry.id]?.receipt;
          return <button className="devotional-entry" type="button" key={entry.id} aria-pressed={doc?.id === entry.id} disabled={busy} onClick={() => void open(entry.id)}>
            <strong>{entry.title}</strong><small>{author ? entry.excerpt : `${entry.author} · ${entry.excerpt}`}</small>
            {completed && <span className="devotional-completed-star" role="img" aria-label="Completed devotional" title="Completed"><Star size={22} fill="currentColor" strokeWidth={1.5} /></span>}
          </button>;
        })}
        {!showAuthorPicker && list && !list.entries.length && <p>{!list.total && !query
          ? 'No published devotionals are available yet.'
          : sort === 'unread'
            ? author ? `You have read all of ${author}’s devotionals.` : 'You have read all published devotionals.'
            : 'No devotionals match this search.'}</p>}
      </div>
      {!showAuthorPicker && <div className="devotional-toolbar">
        <button className="btn secondary" disabled={page === 0 || listBusy} onClick={() => setPage(p => p - 1)}>Previous</button>
        <span>Page {page + 1} · {list?.total ?? '—'} devotionals</span>
        <button className="btn secondary" disabled={!list || (page + 1) * list.page_size >= list.total || listBusy} onClick={() => setPage(p => p + 1)}>Next</button>
      </div>}
    </section>
    <DevotionalProgress userId={userId} onRead={id => void open(id)} />
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">{busyMessage}</p>}
    {error && <div className="notice error" role="alert">{error}<button className="btn secondary" onClick={() => void open(selectedId || undefined)}>Retry devotional</button></div>}
    {doc && <div ref={readerRegion}><BibleFullscreen title={doc.title} readingKind="devotional"><DevotionalText doc={doc}
      afterText={<DevotionalEnd key={doc.reading_token ?? doc.id} completed={!!doc.completed_at || !!completion[doc.id]?.receipt}
        busy={completion[doc.id]?.busy ?? false} error={completion[doc.id]?.error} receipt={completion[doc.id]?.receipt} onReached={() => void finish(doc)} />} />{rewards}</BibleFullscreen></div>}
    {SHOW_AI_DEVOTIONALS && generated && <div ref={readerRegion}>
      <BibleFullscreen title={generated.title} readingKind="devotional">
        <article className="devotional-reader ai-devotional-reader" data-testid="article-generated-devotional">
          <div className="devotional-notice">
            AI-generated devotional · Not Scripture · {submission?.devotionalId === generated.id && submission.status ? 'Submitted' : 'Temporary'}
          </div>
          <h2>{generated.title}</h2>
          <section className="ai-devotional-section">
             <h3><BookOpen size={17} aria-hidden="true" /> Scripture Reading</h3>
            <p className="ai-devotional-reference">{generated.verse.reference} · {generated.verse.translation}</p>
            <blockquote>{generated.verse.text}</blockquote>
            <p className="row-sub">{generated.verse.copyright_notice} <a href={generated.verse.source_url} target="_blank" rel="noopener noreferrer">NIV source</a></p>
          </section>
          <section className="ai-devotional-section">
             <h3>The Real-Life Parallel: {generated.parallel_title}</h3>
             <p>{generated.history.figure} · {generated.history.event}. {generated.history.fact}</p>
            <a href={generated.history.source_url} target="_blank" rel="noopener noreferrer">Source: {generated.history.source_name}</a>
            {generated.history.faith_context && generated.history.faith_source_url && <p className="row-sub">
              Documented Christian context: {generated.history.faith_context}{' '}
              <a href={generated.history.faith_source_url} target="_blank" rel="noopener noreferrer">
                Source: {generated.history.faith_source_name}
              </a>
            </p>}
             <GeneratedParagraphs text={generated.historical_connection} />
          </section>
           <section className="ai-devotional-section">
             <h3>Devotional Reflection</h3>
             <GeneratedParagraphs text={generated.reflection} />
           </section>
           <section className="ai-devotional-section">
             <h3>{generated.gospel_resolution_title}</h3>
             <GeneratedParagraphs text={generated.gospel_resolution} />
           </section>
           <section className="ai-devotional-section">
             <h3>Questions for Reflection &amp; Prayer</h3>
             <h4>Self-Examination:</h4>
             <p>{generated.self_examination}</p>
             <h4>Surrender:</h4>
             <p>{generated.surrender}</p>
           </section>
           <section className="ai-devotional-section ai-devotional-prayer">
             <h3>Closing Prayer:</h3>
             <GeneratedParagraphs text={generated.prayer} />
           </section>
        </article>
        <DevotionalEnd key={generated.reading_token} completed={!!generated.completed_at || !!completion[generated.id]?.receipt}
          busy={completion[generated.id]?.busy ?? false} error={completion[generated.id]?.error}
          receipt={completion[generated.id]?.receipt} onReached={() => void finish(generated)} />
        <section className="ai-devotional-submission" aria-label="Submit devotional for review" data-testid="ai-devotional-submission">
          <h3>Share this devotional</h3>
          <p>Submitting saves this text for admin review. If approved, it can appear in the public library under “Generated”.</p>
          {submission?.devotionalId === generated.id && submission.status
            ? <p role="status">{submission.status === 'pending' ? 'Submitted for admin review.' : submission.status === 'approved' ? 'This devotional has been approved and is public.' : 'This devotional has already been reviewed.'}</p>
            : <button type="button" className="btn secondary"
                disabled={submission?.devotionalId === generated.id && submission.busy}
                onClick={() => void submitGenerated()}
                data-testid="button-submit-generated-devotional">
                {submission?.devotionalId === generated.id && submission.busy ? 'Submitting…' : 'Submit to admins for review'}
              </button>}
          {submission?.devotionalId === generated.id && submission.error && <p className="notice error" role="alert">{submission.error}</p>}
        </section>
        {rewards}
      </BibleFullscreen>
    </div>}
  </div>;
}
