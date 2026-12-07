import { shouldReduceMotion } from '@/lib/motion-preference';
import { playerErrorMessage } from '@/lib/player-message';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { AlertCircle, ArrowLeft, ArrowRight, BookMarked, BookOpen, Check, ChevronDown, Clock3, Gift, Headphones, LockKeyhole, Maximize, Pause, RefreshCw, Shuffle, Sparkles, Star } from 'lucide-react';
import {
  bibleBooks,
  bibleChapter,
  bibleChapterPreview,
  bibleClaim,
  bibleVerseReact,
  bibleVerseReactionState,
  bibleHubVisit,
  bibleStreakClaim,
  bibleHeartbeat,
  bibleState,
  bibleSessionId,
  biblePrayerInbox,
  biblePrayerMarkSeen,
  biblePrayerNotificationState,
  biblePrayerSubmit,
  biblePrayerReact,
  biblePrayerDelete,
  bibleDailyReference,
  openBlessedCrate,
  randomBibleReference,
  type BibleBook,
  type BibleChapter,
  type BibleTranslationId,
  type BibleVerseReactionState,
  type BibleClaimReceipt,
  type BibleHubVisitStreak,
  type BibleStreakReceipt,
  type BibleReadingState,
  type BlessedCrateCard,
  type BlessedCrateOutcome,
} from '@/lib/bible-db';
import './bible.css';
import './bible-inspired-production.css';
import './bible-tome-production.css';
import './bible-visit-streak.css';
import { BibleFullscreen, type BibleFullscreenHandle } from '@/components/bible-fullscreen';
import { BibleAudioPlayer } from '@/components/bible-audio-player';
import { BibleDevotionals } from '@/components/bible-devotionals';
import { BibleStreak } from '@/components/bible-streak';
import { BibleHubRecords } from '@/components/bible-hub-records';
import { BibleVisitStreak } from '@/components/bible-visit-streak';
import { BiblePrayerInbox } from '@/components/bible-prayer-inbox';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard } from '@/components/specimen-card';
import { useProfileNotes } from '@/lib/profile-notes';
import { useHubAppearance } from '@/components/hub-appearance-provider';

const IDLE_MS = 90_000;
const HEARTBEAT_MS = 15_000;
const CAP_SECONDS = 600;
const CLAIMS_PER_CRATE = 6;
const POSITION_KEY_PREFIX = 'beast-fusion-bible-position';
const TRANSLATION_KEY = 'beast-fusion-bible-translation';
type SavedPosition = { bookId: string; chapter: number };
function savedBibleTranslation(): BibleTranslationId {
  try {
    const saved = localStorage.getItem(TRANSLATION_KEY);
    return saved === 'WEB' || saved === 'NIV' ? saved : 'NIV';
  } catch {
    return 'NIV';
  }
}
function bibleTranslationLabel(translation: BibleTranslationId) {
  return translation === 'NIV' ? 'New International Version (NIV)' : 'World English Bible (WEB)';
}
function easternDayKey() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function requestId() {
  return crypto.randomUUID();
}
function tabSessionId() {
  return bibleSessionId();
}
function positionKey(userId: string) { return `${POSITION_KEY_PREFIX}:${userId}`; }
function savedPosition(key: string): SavedPosition | null {
  try {
    const value = localStorage.getItem(key);
    if (!value) return null;
    const parsed = JSON.parse(value) as SavedPosition;
    return parsed && typeof parsed.bookId === 'string' && Number.isInteger(parsed.chapter) ? parsed : null;
  } catch {
    return null;
  }
}
function elapsedLabel(seconds: number) {
  const safe = Math.max(0, Math.min(CAP_SECONDS, Math.floor(seconds)));
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}
function chapterLabel(chapter: BibleChapter | null) {
  return chapter ? `${chapter.book.name} ${chapter.chapter}` : 'Choose a passage';
}
function BibleVerseOfDay({ books, booksLoading, translation }: { books: BibleBook[] | null; booksLoading: boolean; translation: BibleTranslationId }) {
  const [day, setDay] = useState(easternDayKey);
  const [attempt, setAttempt] = useState(0);
  const [verse, setVerse] = useState<{ reference: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [reaction, setReaction] = useState<BibleVerseReactionState | null>(null);
  const [reactionLoading, setReactionLoading] = useState(true);
  const [reactionBusy, setReactionBusy] = useState(false);
  const [reactionError, setReactionError] = useState('');
  const [reactionAttempt, setReactionAttempt] = useState(0);
  const reactionPendingRef = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setDay(easternDayKey()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!books) return;
    let active = true;
    setVerse(null);
    setError('');
    void bibleDailyReference(day).then(reference => {
      const book = books.find(entry => entry.id === reference.book_id);
      if (!book) throw new Error('Today’s verse could not be found in the reading list.');
      return bibleChapterPreview(book.id, reference.chapter, translation).then(chapter => {
        if (!active) return;
        const found = chapter.verses.find(entry => entry.verse === reference.verse);
        if (!found) throw new Error('This verse is not available in the reading text.');
        setVerse({ reference: `${book.name} ${reference.chapter}:${reference.verse}`, text: found.text });
      });
    }).catch(reason => {
      if (active) setError(playerErrorMessage(reason, 'Today’s verse could not be loaded.'));
    });
    return () => { active = false; };
  }, [books, day, attempt, translation]);
  useEffect(() => {
    let active = true;
    setReaction(null);
    setReactionError('');
    setReactionLoading(true);
    let requestInFlight = false;
    const load = async () => {
      if (document.hidden || reactionPendingRef.current || requestInFlight) return;
      requestInFlight = true;
      try {
        const next = await bibleVerseReactionState(day);
        if (active) {
          setReaction(next);
          setReactionError('');
        }
      } catch (reason) {
        if (active) setReactionError(playerErrorMessage(reason, 'Heart reactions could not be loaded.'));
      } finally {
        requestInFlight = false;
        if (active) setReactionLoading(false);
      }
    };
    const refresh = () => { if (!document.hidden) void load(); };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [day, reactionAttempt]);
  const reactToVerse = async () => {
    if (!reaction || reaction.day !== day || reactionBusy || reactionPendingRef.current) return;
    const previous = reaction;
    const active = !previous.mine;
    reactionPendingRef.current = true;
    setReactionBusy(true);
    setReactionError('');
    setReaction({
      ...previous,
      mine: active,
      count: Math.max(0, previous.count + (active ? 1 : -1)),
    });
    try {
      setReaction(await bibleVerseReact(day, active));
    } catch (reason) {
      setReaction(previous);
      setReactionError(playerErrorMessage(reason, 'Your heart reaction could not be saved.'));
    } finally {
      reactionPendingRef.current = false;
      setReactionBusy(false);
    }
  };
  const currentReaction = reaction?.day === day ? reaction : null;
  return <section className="bible-card bible-verse-of-day" aria-labelledby="bible-verse-day-heading" data-testid="panel-bible-verse-of-day">
    <div className="bible-card-kicker" id="bible-verse-day-heading">Verse of the day · {bibleTranslationLabel(translation)}</div>
    {verse ? <>
      <blockquote className="bible-verse-day-text">“{verse.text}”</blockquote>
      <div className="bible-verse-day-footer">
        <div className="bible-verse-day-reference">{verse.reference} · {translation}</div>
        <button type="button" className={`bible-verse-react${currentReaction?.mine ? ' mine' : ''}`}
          onClick={() => void reactToVerse()} disabled={!currentReaction || reactionLoading || reactionBusy}
          aria-pressed={currentReaction?.mine ?? false}
          aria-label={currentReaction
            ? `${currentReaction.mine ? 'Remove your heart from' : 'Heart'} today’s verse. ${currentReaction.count} ${currentReaction.count === 1 ? 'person has' : 'people have'} reacted.`
            : 'Loading today’s verse reactions'}
          data-testid="button-bible-daily-verse-heart">
          <span aria-hidden="true">❤️</span>
          <b data-testid="text-bible-daily-verse-heart-count">{currentReaction?.count ?? '—'}</b>
        </button>
      </div>
      {reactionError && <div className="bible-verse-day-reaction-error" role="status">
        <span>Heart reactions unavailable.</span>
        <button type="button" onClick={() => setReactionAttempt(value => value + 1)} data-testid="button-bible-verse-reaction-retry">Retry</button>
      </div>}
    </>
      : error ? <div className="bible-verse-day-status" role="status">{error}<button type="button" className="bible-action secondary" onClick={() => setAttempt(value => value + 1)} data-testid="button-bible-verse-retry"><RefreshCw size={13} />Try again</button></div>
        : <p className="bible-verse-day-status" role="status">{booksLoading ? 'Loading today’s verse…' : 'Preparing today’s verse…'}</p>}
  </section>;
}
function ClaimAction({
  seconds,
  busy,
  onClaim,
  placement,
  receipt,
}: {
  seconds: number;
  busy: boolean;
  onClaim: () => void;
  placement: 'top' | 'bottom';
  receipt: BibleClaimReceipt | null;
}) {
  const eligible = seconds >= CAP_SECONDS;
  return <div className={placement === 'bottom' ? 'bible-bottom-claim' : ''}>
    <button className="bible-action bible-claim-action" type="button" onClick={onClaim} disabled={!eligible || busy} data-testid={`button-bible-claim-${placement}`}>
      {busy ? <RefreshCw size={15} /> : eligible ? <Gift size={15} /> : <LockKeyhole size={15} />}
      {busy ? 'Claiming account reward…' : eligible ? 'Claim 1,000 XP + 1,000 coins' : `Reading reward · ${elapsedLabel(seconds)} / 10:00`}
    </button>
    {receipt && <p className="bible-progress-note" data-testid={`text-bible-claim-result-${placement}`}><strong>Last claim:</strong> +{receipt.account_xp} account XP · +{receipt.coins} coins · Level {receipt.level_after}{receipt.crate_awarded ? ' · Blessed Crate earned' : ''}.</p>}
    <p className="bible-progress-note">
      {eligible ? 'Your 10-minute reading reward is ready. Claim it to begin another reward period.' : 'At 10:00, reward progress pauses until you claim 1,000 account XP and 1,000 coins, or 2,000 of each during Double Weekend or an active Supporter bonus. Tracked reading time can continue.'}
    </p>
  </div>;
}

export function BiblePage({ refresh, userId }: { refresh: () => void; userId: string }) {
  const { seasonal } = useHubAppearance();
  const profileNotes = useProfileNotes(userId);
  const savedPositionKey = positionKey(userId);
  const [sessionId] = useState(tabSessionId);
  const [catalog, setCatalog] = useState<{ books: BibleBook[]; sourceUrl: string; notice: string } | null>(null);
  const [booksLoading, setBooksLoading] = useState(true);
  const [booksError, setBooksError] = useState('');
  const [bookId, setBookId] = useState('');
  const [chapterNumber, setChapterNumber] = useState(1);
  const [translation, setTranslation] = useState<BibleTranslationId>(savedBibleTranslation);
  const [passage, setPassage] = useState<BibleChapter | null>(null);
  const [readingMode, setReadingMode] = useState<'bible' | 'devotional' | 'prayers'>('bible');
  const [hasNewPrayerRequest, setHasNewPrayerRequest] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioVerse, setAudioVerse] = useState<number | null>(null);
  const [audioVerseStarter, setAudioVerseStarter] = useState<((verse: number) => void) | null>(null);
  const [devotionalReady, setDevotionalReady] = useState(false);
  const [passageLoading, setPassageLoading] = useState(false);
  const [passageError, setPassageError] = useState('');
  const [chapterAttempt, setChapterAttempt] = useState(0);
  const [randomBusy, setRandomBusy] = useState<'chapter' | 'verse' | null>(null);
  const [randomError, setRandomError] = useState('');
  const [selectedVerse, setSelectedVerse] = useState<number | null>(null);
  const [verseFavoriteError, setVerseFavoriteError] = useState('');
  const randomLock = useRef(false);
  const scrollToRandom = useRef(false);
  const reader = useRef<HTMLElement>(null);
  const bibleFullscreen = useRef<BibleFullscreenHandle>(null);
  const [state, setState] = useState<BibleReadingState | null>(null);
  const [hubVisitStreak, setHubVisitStreak] = useState<BibleHubVisitStreak | null>(null);
  const [hubVisitLoading, setHubVisitLoading] = useState(true);
  const [hubVisitError, setHubVisitError] = useState('');
  const [hubVisitRetry, setHubVisitRetry] = useState(0);
  const [stateLoading, setStateLoading] = useState(true);
  const [stateError, setStateError] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [streakBusy, setStreakBusy] = useState(false);
  const [streakReceipt, setStreakReceipt] = useState<BibleStreakReceipt | null>(null);
  const [streakError, setStreakError] = useState('');
  const streakLock = useRef(false);
  const streakRequestId = useRef(requestId());
  const [claimReceipt, setClaimReceipt] = useState<BibleClaimReceipt | null>(null);
  const [crateBusy, setCrateBusy] = useState(false);
  const [crateOutcome, setCrateOutcome] = useState<BlessedCrateOutcome | null>(null);
  const [activityAt, setActivityAt] = useState(0);
  const [idleMs, setIdleMs] = useState(IDLE_MS);
  const idleMsRef = useRef(IDLE_MS);
  const [now, setNow] = useState(Date.now());
  const [heartbeatError, setHeartbeatError] = useState('');
  const heartbeatBusy = useRef(false);
  const resetClock = useRef(true);
  const claimLock = useRef(false);
  const crateLock = useRef(false);
  const claimRequestId = useRef(requestId());
  const crateRequestId = useRef(requestId());
  const passageReadyRef = useRef(false);
  const audioPlayingRef = useRef(false);
  const activeAtRef = useRef(0);
  const stateReadyRef = useRef(false);
  const bookIdRef = useRef('');
  const chapterRef = useRef(1);
  const refreshState = useCallback(async () => {
    setStateLoading(true);
    setStateError('');
    try {
      const next = await bibleState(sessionId);
      setState(next);
      setStateError('');
      return next;
    } catch (error) {
      setStateError(playerErrorMessage(error, 'Could not load reading progress.'));
      throw error;
    } finally {
      setStateLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    try { localStorage.setItem(TRANSLATION_KEY, translation); } catch { /* Keep the device preference in React state if storage is unavailable. */ }
  }, [translation]);

  useEffect(() => {
    let alive = true;
    setBooksLoading(true);
    Promise.all([bibleBooks(), refreshState().catch(() => null)]).then(([result, progress]) => {
      if (!alive) return;
      setCatalog({ books: result.books, sourceUrl: result.source_url, notice: result.copyright_notice });
      const limit = result.idle_seconds * 1000;
      setIdleMs(limit);
      idleMsRef.current = limit;
      setBooksError('');
      const saved = progress ? { bookId: progress.book_id, chapter: progress.chapter } : savedPosition(savedPositionKey);
      const initial = result.books.find((book) => book.id === saved?.bookId) || result.books[0];
      if (initial) {
        setBookId(initial.id);
        setChapterNumber(saved?.bookId === initial.id && saved.chapter >= 1 && saved.chapter <= initial.chapter_count ? saved.chapter : 1);
      }
    }).catch((error: unknown) => {
      if (alive) setBooksError(playerErrorMessage(error, 'The book list could not be loaded.'));
    }).finally(() => { if (alive) setBooksLoading(false); });
    return () => { alive = false; };
  }, [refreshState, savedPositionKey]);

  useEffect(() => {
    let alive = true;
    setHubVisitStreak(null);
    setHubVisitLoading(true);
    setHubVisitError('');
    bibleHubVisit().then((streak) => {
      if (!alive) return;
      setHubVisitStreak(streak);
    }).catch((error: unknown) => {
      if (!alive) return;
      setHubVisitError(playerErrorMessage(error, "Today's Bible Hub visit could not be recorded."));
    }).finally(() => {
      if (alive) setHubVisitLoading(false);
    });
    return () => { alive = false; };
  }, [userId, hubVisitRetry]);

  useEffect(() => {
    let alive = true;
    let inFlight = false;
    if (readingMode === 'prayers') {
      void biblePrayerMarkSeen().then(() => {
        if (alive) setHasNewPrayerRequest(false);
      }).catch(() => {
        void biblePrayerNotificationState().then(status => {
          if (alive) setHasNewPrayerRequest(status.has_new);
        }).catch(() => undefined);
      });
      return () => { alive = false; };
    }
    const refreshPrayerBadge = async () => {
      if (!alive || inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        const status = await biblePrayerNotificationState();
        if (alive) setHasNewPrayerRequest(status.has_new);
      } catch {
        // Keep the last known badge state if the inbox service is temporarily unavailable.
      } finally {
        inFlight = false;
      }
    };
    const refreshWhenVisible = () => { void refreshPrayerBadge(); };
    void refreshPrayerBadge();
    const timer = window.setInterval(refreshWhenVisible, 60_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [userId, readingMode]);

  useEffect(() => {
    bookIdRef.current = bookId;
    chapterRef.current = chapterNumber;
    if (readingMode !== 'bible' || !bookId || !catalog?.books.some((book) => book.id === bookId)) return;
    try { localStorage.setItem(savedPositionKey, JSON.stringify({ bookId, chapter: chapterNumber })); } catch { /* Position saving is optional. */ }
    let alive = true;
    setPassage(null);
    setPassageLoading(true);
    setPassageError('');
    bibleChapter(bookId, chapterNumber, sessionId, translation).then((result) => {
      if (!alive) return;
      setPassage(result);
    }).catch((error: unknown) => {
      if (alive) setPassageError(playerErrorMessage(error, 'This passage could not be loaded.'));
    }).finally(() => { if (alive) setPassageLoading(false); });
    return () => { alive = false; };
  }, [bookId, chapterNumber, catalog, chapterAttempt, savedPositionKey, sessionId, readingMode, translation]);

  const readingReady = readingMode === 'bible'
    ? !!passage?.verses.length && !passageLoading : devotionalReady;
  useEffect(() => { passageReadyRef.current = readingReady; }, [readingReady]);

  useEffect(() => {
    if (!passage || !scrollToRandom.current) return;
    scrollToRandom.current = false;
    const target = selectedVerse
      ? reader.current?.querySelector<HTMLElement>(`[data-testid="text-bible-verse-${selectedVerse}"]`)
      : reader.current?.querySelector<HTMLElement>('[data-testid="text-bible-chapter-heading"]');
    target?.scrollIntoView({ behavior: shouldReduceMotion() ? 'instant' : 'smooth', block: 'center' });
    target?.focus({ preventScroll: true });
  }, [passage, selectedVerse]);

  useEffect(() => {
    stateReadyRef.current = !!state;
  }, [state]);

  const registerActivity = useCallback(() => {
    const timestamp = Date.now();
    activeAtRef.current = timestamp;
    setActivityAt(timestamp);
    setNow(timestamp);
  }, []);

  const onAudioPlaybackChange = useCallback((playing: boolean) => {
    audioPlayingRef.current = playing;
    setAudioPlaying(playing);
    if (playing) registerActivity();
    else {
      activeAtRef.current = 0;
      setActivityAt(0);
    }
  }, [registerActivity]);

  const onAudioVerseChange = useCallback((verse: number | null) => {
    setAudioVerse(verse);
    if (verse === null) return;
    requestAnimationFrame(() => {
      const target = reader.current?.querySelector<HTMLElement>(`[data-testid="text-bible-verse-${verse}"]`);
      target?.scrollIntoView({ behavior: shouldReduceMotion() ? 'instant' : 'smooth', block: 'center' });
    });
  }, []);
  const registerAudioVerseStarter = useCallback((starter: ((verse: number) => void) | null) => {
    setAudioVerseStarter(() => starter);
  }, []);

  const onDevotionalReady = useCallback((ready: boolean) => {
    setDevotionalReady(ready);
    if (ready) registerActivity();
    else {
      passageReadyRef.current = false;
      resetClock.current = true; activeAtRef.current = 0; setActivityAt(0);
    }
  }, [registerActivity]);

  const chooseReadingMode = (mode: 'bible' | 'devotional' | 'prayers') => {
    if (mode === readingMode) return;
    audioPlayingRef.current = false;
    setAudioPlaying(false);
    passageReadyRef.current = false; resetClock.current = true; activeAtRef.current = 0;
    setActivityAt(0); setDevotionalReady(false); setReadingMode(mode);
  };

  useEffect(() => {
    const eventNames: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    const onActivity = () => registerActivity();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        resetClock.current = true;
        activeAtRef.current = 0;
        setActivityAt(0);
        void bibleHeartbeat({ session_id: sessionId, has_text: false, visible: false, active: false }).catch(() => undefined);
      } else if (audioPlayingRef.current) {
        registerActivity();
      }
    };
    const onConnectionChange = () => {
      resetClock.current = true;
      activeAtRef.current = 0;
      setActivityAt(0);
    };
    eventNames.forEach((name) => window.addEventListener(name, onActivity, { passive: true, capture: name === 'scroll' }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('offline', onConnectionChange);
    window.addEventListener('online', onConnectionChange);
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      eventNames.forEach((name) => window.removeEventListener(name, onActivity, name === 'scroll'));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('offline', onConnectionChange);
      window.removeEventListener('online', onConnectionChange);
      window.clearInterval(interval);
      void bibleHeartbeat({ session_id: sessionId, has_text: false, visible: false, active: false }).catch(() => undefined);
    };
  }, [registerActivity, sessionId]);

  const eligibleActivity = readingReady && (
    audioPlaying || (activityAt > 0 && now - activityAt < idleMs)
  );
  useEffect(() => {
    if (!eligibleActivity) {
      resetClock.current = true;
      void bibleHeartbeat({ session_id: sessionId, has_text: false, visible: document.visibilityState === 'visible', active: false }).catch(() => undefined);
    } else if (!heartbeatBusy.current && document.visibilityState === 'visible') {
      heartbeatBusy.current = true;
      const start = async () => {
        if (resetClock.current) {
          await bibleHeartbeat({ session_id: sessionId, has_text: false, visible: true, active: false });
          resetClock.current = false;
        }
        return bibleHeartbeat({ session_id: sessionId, has_text: true, visible: true, active: true });
      };
      void start()
        .then(next => { setState(next); setHeartbeatError(''); })
        .catch((error: unknown) => {
          resetClock.current = true;
          activeAtRef.current = 0;
          setActivityAt(0);
          setHeartbeatError(playerErrorMessage(error, 'Reading time could not be updated.'));
        })
        .finally(() => { heartbeatBusy.current = false; });
    }
  }, [eligibleActivity, sessionId]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (heartbeatBusy.current || !stateReadyRef.current || !passageReadyRef.current) return;
      const listening = audioPlayingRef.current;
      if (document.visibilityState !== 'visible' || (!listening && (Date.now() - activeAtRef.current >= idleMsRef.current || !activeAtRef.current))) return;
      heartbeatBusy.current = true;
      const sendHeartbeat = async () => {
        if (resetClock.current) {
          await bibleHeartbeat({ session_id: sessionId, has_text: false, visible: true, active: false });
          resetClock.current = false;
        }
        return bibleHeartbeat({ session_id: sessionId, has_text: true, visible: true, active: true });
      };
      void sendHeartbeat()
        .then((next) => { setState(next); setHeartbeatError(''); })
        .catch((error: unknown) => {
          resetClock.current = true;
          activeAtRef.current = 0;
          setActivityAt(0);
          setHeartbeatError(playerErrorMessage(error, 'Reading time could not be updated.'));
        })
        .finally(() => { heartbeatBusy.current = false; });
    }, HEARTBEAT_MS);
    return () => window.clearInterval(interval);
  }, [sessionId]);

  const selectedBook = catalog?.books.find((book) => book.id === bookId) || null;
  const selectedBookIndex = catalog?.books.findIndex((book) => book.id === bookId) ?? -1;
  const hasNextChapter = !!selectedBook && (
    chapterNumber < selectedBook.chapter_count ||
    (selectedBookIndex >= 0 && !!catalog?.books[selectedBookIndex + 1])
  );
  const seconds = state?.seconds ?? 0;
  const active = (audioPlaying && readingReady) || (activityAt > 0 && now - activityAt < idleMs);
  const claimsUntil = state?.claims_until_crate ?? CLAIMS_PER_CRATE;
  const claimsProgress = Math.min(CLAIMS_PER_CRATE, Math.max(0, CLAIMS_PER_CRATE - claimsUntil));
  const progressPercent = Math.min(100, (seconds / CAP_SECONDS) * 100);

  const chooseBook = (nextId: string) => {
    setSelectedVerse(null);
    setRandomError('');
    scrollToRandom.current = false;
    const book = catalog?.books.find((entry) => entry.id === nextId);
    setBookId(nextId);
    setChapterNumber(1);
    setPassage(null);
    setPassageError('');
    if (book) registerActivity();
  };
  const changeChapter = (next: number) => {
    if (!selectedBook || next < 1 || next > selectedBook.chapter_count) return;
    setSelectedVerse(null);
    setRandomError('');
    scrollToRandom.current = false;
    setChapterNumber(next);
    setPassage(null);
    registerActivity();
  };

  const advanceAudioChapter = () => {
    if (!catalog || !selectedBook) return false;
    let nextBookId = bookId;
    let nextChapter = chapterNumber + 1;
    if (nextChapter > selectedBook.chapter_count) {
      const currentBookIndex = catalog.books.findIndex((book) => book.id === selectedBook.id);
      const nextBook = catalog.books[currentBookIndex + 1];
      if (!nextBook) return false;
      nextBookId = nextBook.id;
      nextChapter = 1;
    }

    setSelectedVerse(null);
    setRandomError('');
    scrollToRandom.current = true;
    setBookId(nextBookId);
    setChapterNumber(nextChapter);
    setPassage(null);
    setPassageError('');
    passageReadyRef.current = false;
    registerActivity();
    return true;
  };

  const chooseRandom = async (kind: 'chapter' | 'verse') => {
    if (randomLock.current || passageLoading) return;
    randomLock.current = true;
    setRandomBusy(kind);
    setRandomError('');
    try {
      const next = await randomBibleReference(kind, sessionId);
      const book = catalog?.books.find(entry => entry.id === next.book_id);
      if (!book || !Number.isInteger(next.chapter) || next.chapter < 1 || next.chapter > book.chapter_count ||
          (kind === 'verse' && (!Number.isInteger(next.verse) || (next.verse ?? 0) < 1))) {
        throw new Error('The reading service returned an invalid passage. Please try again.');
      }
      setSelectedVerse(kind === 'verse' ? next.verse : null);
      setBookId(next.book_id);
      setChapterNumber(next.chapter);
      setPassage(null);
      passageReadyRef.current = false;
      scrollToRandom.current = true;
      setChapterAttempt(attempt => attempt + 1); // Also reload when the same chapter is drawn.
      registerActivity();
    } catch (error) {
      setRandomError(playerErrorMessage(error, 'Could not choose a random passage.'));
    } finally {
      randomLock.current = false;
      setRandomBusy(null);
    }
  };

  const claimStreak = async () => {
    if (streakLock.current || !state?.daily_streak?.eligible) return;
    streakLock.current = true;
    setStreakBusy(true);
    setStreakError('');
    try {
      const receipt = await bibleStreakClaim(streakRequestId.current);
      setStreakReceipt(receipt);
      streakRequestId.current = requestId();
      refresh();
      await refreshState();
    } catch (error) {
      setStreakError(playerErrorMessage(error, 'Could not claim your daily streak. Retry safely.'));
    } finally {
      streakLock.current = false;
      setStreakBusy(false);
    }
  };
  const claimReward = async () => {
    if (claimLock.current || seconds < CAP_SECONDS) return;
    claimLock.current = true;
    setClaimBusy(true);
    setStateError('');
    try {
      const receipt = await bibleClaim({ session_id: sessionId, request_id: claimRequestId.current });
      setClaimReceipt(receipt);
      claimRequestId.current = requestId();
      setState((current) => current ? { ...current, seconds: 0, claims_until_crate: receipt.claims_until_crate, sealed_crates: receipt.sealed_crates } : current);
      refresh();
      await refreshState();
      if (passageReadyRef.current && document.visibilityState === 'visible') {
        setState(await bibleHeartbeat({ session_id: sessionId, has_text: true, visible: true, active: true }));
      }
    } catch (error) {
      setStateError(playerErrorMessage(error, 'The account reward could not be claimed.'));
    } finally {
      claimLock.current = false;
      setClaimBusy(false);
    }
  };

  const openCrate = async () => {
    if (crateLock.current || !state?.sealed_crates) return;
    crateLock.current = true;
    setCrateBusy(true);
    setCrateOutcome(null);
    setStateError('');
    try {
      const outcome = await openBlessedCrate(crateRequestId.current);
      setCrateOutcome(outcome);
      crateRequestId.current = requestId();
      setState((current) => current ? { ...current, sealed_crates: outcome.sealed_crates } : current);
      refresh();
      await refreshState();
    } catch (error) {
      setStateError(playerErrorMessage(error, 'The Blessed Crate could not be opened.'));
    } finally {
      crateLock.current = false;
      setCrateBusy(false);
    }
  };

  const retryBooks = () => {
    setBooksError('');
    setBooksLoading(true);
    bibleBooks().then((result) => {
      setCatalog({ books: result.books, sourceUrl: result.source_url, notice: result.copyright_notice });
      const saved = savedPosition(savedPositionKey);
      const initial = result.books.find((book) => book.id === (bookId || saved?.bookId)) || result.books[0];
      if (initial) {
        setBookId(initial.id);
        setChapterNumber(bookId === initial.id ? chapterNumber : saved?.bookId === initial.id ? saved.chapter : 1);
      }
    }).catch((error: unknown) => setBooksError(playerErrorMessage(error, 'The book list could not be loaded.')))
      .finally(() => setBooksLoading(false));
  };

  const claimMessage = claimReceipt
    ? `Timer reset to ${elapsedLabel(claimReceipt.seconds)}. +${claimReceipt.account_xp.toLocaleString()} account XP and +${claimReceipt.coins.toLocaleString()} coins. ${claimReceipt.crate_awarded ? 'A Blessed Crate was earned.' : `${claimReceipt.claims_until_crate} claims until the next Blessed Crate.`}`
    : '';

  return <div className={seasonal ? 'bible-inspired' : 'bible-inspired-legacy'}>
    <div className="bible-inspired-world" aria-hidden="true">
      <span className="bible-inspired-moon" />
      <span className="bible-inspired-firefly firefly-one" />
      <span className="bible-inspired-firefly firefly-two" />
      <span className="bible-inspired-firefly firefly-three" />
      <span className="bible-inspired-leaf leaf-one" />
      <span className="bible-inspired-leaf leaf-two" />
      <span className="bible-inspired-leaf leaf-three" />
      <span className="bible-inspired-candle candle-right" />
      <span className="bible-inspired-candle candle-right-low" />
    </div>
    <div className="bible-inspired-frame">
      <div className="bible-inspired-inner">
  <div className="bible-page" data-testid="page-bible">
    <header className="bible-masthead">
      <div>
        <div className="eyebrow">Quiet hours · field journal</div>
        <h1>Bible Hub</h1>
        <p className="subhead">A quiet place to read, return to your last passage, and take a little time apart from the field.</p>
      </div>
      <div className="bible-masthead-tools">
        <div className="bible-edition"><BookOpen size={15} aria-hidden="true" />{readingMode === 'bible' ? bibleTranslationLabel(translation) : readingMode === 'devotional' ? 'Admin-written devotionals' : 'Community prayer inbox'}</div>
        <BibleVisitStreak streak={hubVisitStreak} loading={hubVisitLoading} error={hubVisitError}
          onRetry={() => setHubVisitRetry((retry) => retry + 1)} />
      </div>
      <span className="bible-header-bookmark" aria-hidden="true" />
    </header>

    <BibleVerseOfDay books={catalog?.books ?? null} booksLoading={booksLoading} translation={translation} />

    <div className="devotional-toolbar" role="group" aria-label="Bible Hub sections" style={{ marginBottom: 18 }}>
      <button type="button" className={`btn ${readingMode === 'bible' ? '' : 'secondary'}`} aria-pressed={readingMode === 'bible'} onClick={() => chooseReadingMode('bible')} data-testid="button-reading-bible">Bible ({translation})</button>
      <button type="button" className={`btn ${readingMode === 'devotional' ? '' : 'secondary'}`} aria-pressed={readingMode === 'devotional'} onClick={() => chooseReadingMode('devotional')} data-testid="button-reading-devotionals">Devotionals</button>
      <button type="button" className={`btn ${readingMode === 'prayers' ? '' : 'secondary'} bible-prayer-inbox-tab`}
        aria-label={hasNewPrayerRequest && readingMode !== 'prayers' ? 'Prayer inbox, new requests' : 'Prayer inbox'}
        aria-pressed={readingMode === 'prayers'} onClick={() => chooseReadingMode('prayers')} data-testid="button-bible-prayer-inbox">
        Prayer inbox
        {hasNewPrayerRequest && readingMode !== 'prayers' && <span className="bible-prayer-new-dot" aria-hidden="true" data-testid="indicator-new-prayer" />}
      </button>
    </div>
    {readingMode === 'bible' && <button type="button" className="bible-mobile-reader-entry"
      disabled={!passage?.verses.length || passageLoading}
      onClick={event => bibleFullscreen.current?.open(event.currentTarget)}
      data-testid="button-bible-mobile-reader">
      <Maximize size={20} aria-hidden="true" />
      {passageLoading ? 'Loading Bible passage…' : 'Read Bible full screen'}
    </button>}
    {readingMode === 'bible' && booksError && <div className="bible-status error" role="alert" data-testid="status-bible-books-error"><AlertCircle size={16} /><span>{booksError}<button className="bible-action secondary" style={{ width: 'auto', minHeight: 32, margin: '8px 0 0' }} onClick={retryBooks} type="button" data-testid="button-bible-books-retry"><RefreshCw size={13} /> Retry book list</button></span></div>}
    {readingMode === 'prayers' ? <BiblePrayerInbox
      onLoad={biblePrayerInbox}
      onSubmit={biblePrayerSubmit}
      onPray={biblePrayerReact}
      onDelete={biblePrayerDelete}
    /> : <div className="bible-workspace">
      <aside className="bible-sidebar" aria-label="Reading and reward controls">
        {readingMode === 'bible' && <section className="bible-card bible-controls">
          <div className="bible-card-kicker">Find your place</div>
          {booksLoading ? <div className="bible-skeleton" aria-label="Loading book list" /> : catalog?.books.length ? <>
            <label className="bible-field"><span>Translation</span><select className="bible-select" value={translation}
              onChange={(event) => setTranslation(event.target.value as BibleTranslationId)} data-testid="select-bible-translation">
              <option value="NIV">New International Version (NIV)</option>
              <option value="WEB">World English Bible (WEB)</option>
            </select></label>
            <label className="bible-field"><span>Book</span><select className="bible-select" value={bookId} onChange={(event) => chooseBook(event.target.value)} data-testid="select-bible-book">
              {catalog.books.map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
            </select></label>
            {selectedBook && <>
              <label className="bible-field"><span>Chapter</span><select className="bible-select" value={chapterNumber} onChange={(event) => changeChapter(Number(event.target.value))} data-testid="select-bible-chapter">
                {Array.from({ length: selectedBook.chapter_count }, (_, index) => index + 1).map((number) => <option key={number} value={number}>Chapter {number}</option>)}
              </select></label>
              <div className="bible-chapter-row">
                <button type="button" className="bible-chapter-step" onClick={() => changeChapter(chapterNumber - 1)} disabled={chapterNumber <= 1} data-testid="button-bible-previous"><ArrowLeft size={14} /> Previous</button>
                <button type="button" className="bible-chapter-step" onClick={() => changeChapter(chapterNumber + 1)} disabled={chapterNumber >= selectedBook.chapter_count} data-testid="button-bible-next">Next <ArrowRight size={14} /></button>
              </div>
              <div className="bible-random-row">
                <button type="button" className="bible-action secondary" disabled={!!randomBusy || passageLoading} onClick={() => void chooseRandom('verse')} data-testid="button-bible-random-verse"><Shuffle size={15} />{randomBusy === 'verse' ? 'Choosing verse…' : 'Random Verse'}</button>
                <button type="button" className="bible-action secondary" disabled={!!randomBusy || passageLoading} onClick={() => void chooseRandom('chapter')} data-testid="button-bible-random-chapter"><Shuffle size={15} />{randomBusy === 'chapter' ? 'Choosing chapter…' : 'Random Chapter'}</button>
              </div>
              {randomError && <p className="bible-status error" role="alert">{randomError}</p>}
            </>}
          </> : !booksError ? <div className="bible-status" role="status"><BookMarked size={15} />The reading service has no books available.</div> : null}
        </section>}

        <BibleStreak streak={state?.daily_streak} busy={streakBusy} receipt={streakReceipt} error={streakError} onClaim={() => void claimStreak()} placement="top" />

        <section className="bible-card bible-meter-card" aria-labelledby="bible-time-heading">
          <div className="bible-card-kicker" id="bible-time-heading">Reading time</div>
          <div className="bible-meter-head"><strong className="bible-meter-time" data-testid="text-bible-reading-time">{stateLoading && !state ? '—:—' : elapsedLabel(seconds)}</strong><span className="bible-meter-cap">10 minute cap</span></div>
          <div className="bible-meter-track" role="progressbar" aria-label="Progress to reading reward" aria-valuemin={0} aria-valuemax={CAP_SECONDS} aria-valuenow={Math.min(CAP_SECONDS, seconds)}><div className="bible-meter-fill" style={{ width: `${progressPercent}%` }} /></div>
          <div className="bible-meter-foot"><span>{seconds >= CAP_SECONDS ? 'Claim available' : 'Progress to claim'}</span><span>10:00</span></div>
          <div className="bible-pending"><Clock3 size={15} /><span>{seconds >= CAP_SECONDS ? 'Pending reward: 1,000 account XP + 1,000 coins, or 2,000 of each during Double Weekend or an active Supporter bonus. Reward progress is capped until you claim; total reading time can continue.' : 'Pending reward: 1,000 account XP + 1,000 coins when you reach 10:00, or 2,000 of each during Double Weekend or an active Supporter bonus.'}</span></div>
          <ClaimAction seconds={seconds} busy={claimBusy} onClaim={() => void claimReward()} placement="top" receipt={claimReceipt} />
          <p className="bible-progress-note">Activity checks discourage idling; they cannot prove that someone actually read the text. Reading pauses after {Math.round(idleMs / 1000)} seconds without activity.</p>
        </section>

        <details className="bible-card bible-crate-card" aria-label="Blessed Crate information" data-testid="panel-bible-crate">
          <summary className="bible-crate-summary" data-testid="summary-bible-crate">
            <span className="bible-crate-summary-copy">
              <span className="bible-crate-title"><Gift size={17} /><span className="bible-crate-summary-title" id="bible-crate-heading">Blessed Crates</span></span>
              <span className="bible-crate-summary-status">
                {state?.sealed_crates ?? '—'} sealed · {claimsProgress}/{CLAIMS_PER_CRATE} claims toward the next
              </span>
              <span className="bible-crate-summary-hint">Click for more information</span>
            </span>
            <ChevronDown className="bible-crate-summary-chevron" size={18} aria-hidden="true" />
          </summary>
          <div className="bible-crate-content">
            <div className="bible-crate-count" data-testid="text-bible-sealed-crates">{state?.sealed_crates ?? '—'} <span>sealed</span></div>
            <div className="bible-card-kicker">One crate every six successful claims</div>
            <div className="bible-meter-track" role="progressbar" aria-label="Progress toward next Blessed Crate" aria-valuemin={0} aria-valuemax={CLAIMS_PER_CRATE} aria-valuenow={claimsProgress}><div className="bible-meter-fill" style={{ width: `${(claimsProgress / CLAIMS_PER_CRATE) * 100}%` }} /></div>
            <p className="bible-progress-note" data-testid="text-bible-crate-progress">{claimsProgress} of {CLAIMS_PER_CRATE} successful claims toward your next Blessed Crate.</p>
            <p className="bible-progress-note">Every Blessed Crate grants all three rewards together:</p>
            <ul className="bible-odds" aria-label="Guaranteed Blessed Crate rewards">
              <li><strong>1 card</strong><span>One newly generated triple-element Mythic Fusion</span></li>
              <li><strong>10,000</strong><span>Coins</span></li>
              <li><strong>10</strong><span>Variant Tokens</span></li>
            </ul>
            <p className="bible-progress-note">The fusion uses one active Mythic animal ingredient from each element and a random Power from 0–10. Its recipe is new, so you can set its art in Collection and submit it to become shared art after review. Every crate includes the fusion, 10,000 coins, and 10 Variant Tokens together. Variant Tokens use the existing Simple Mode reward redemption.</p>
            <button className="bible-action secondary" type="button" disabled={!state?.sealed_crates || crateBusy} onClick={() => void openCrate()} data-testid="button-bible-open-crate">
              {crateBusy ? <RefreshCw size={15} /> : <Sparkles size={15} />}
              {crateBusy ? 'Opening Blessed Crate…' : state?.sealed_crates ? 'Open Blessed Crate' : 'No sealed crate to open'}
            </button>
            {state?.active_elsewhere && <p className="bible-progress-note" role="status">Another reading session is active on this account. This tab will not accrue time until the server permits it.</p>}
            {crateOutcome && <CrateReceipt outcome={crateOutcome} />}
          </div>
        </details>
        <BibleHubRecords placement="leaderboards" />
      </aside>

      <section className="bible-reading-page" aria-label={readingMode === 'bible' ? 'Bible passage' : 'Devotional reading'}>
        {verseFavoriteError && <div className="bible-status error" role="alert" data-testid="status-bible-verse-favorite-error"><AlertCircle size={15} />{verseFavoriteError}</div>}
        {profileNotes.error && <div className="bible-status error" role="alert" data-testid="status-bible-favorites-load-error">
          <AlertCircle size={15} /><span>Verse favorites could not be loaded. <button className="bible-action secondary" type="button" style={{ width: 'auto', minHeight: 32, marginTop: 8 }} onClick={() => void profileNotes.reload()} data-testid="button-bible-favorites-retry"><RefreshCw size={13} />Retry</button></span>
        </div>}
        {stateError && <div className="bible-status error" role="alert" data-testid="status-bible-state-error"><AlertCircle size={16} /><span>{stateError}<button className="bible-action secondary" style={{ width: 'auto', minHeight: 32, margin: '8px 0 0' }} type="button" onClick={() => void refreshState().catch(() => undefined)} data-testid="button-bible-state-retry"><RefreshCw size={13} /> Retry progress</button></span></div>}
        {heartbeatError && <div className="bible-status error" role="status" style={{ marginTop: 10 }}><AlertCircle size={15} /><span>{heartbeatError} Reading time remains server-controlled; try again when connected.</span></div>}
        {claimMessage && <div className="bible-status bible-receipt" role="status" data-testid="status-bible-claim-receipt"><Check size={16} /><span><strong>Claim recorded.</strong> {claimMessage} Level {claimReceipt?.level_before} → {claimReceipt?.level_after}.</span></div>}
        {!active && passageReadyRef.current && <div className="bible-resume" role="status" data-testid="status-bible-idle">
          <p><Pause size={14} style={{ verticalAlign: '-3px', marginRight: 5 }} />Reading time is paused. Resume to count only time from now; no offline time is added.</p>
          <button className="bible-action" type="button" onClick={registerActivity} data-testid="button-bible-resume">Resume reading</button>
        </div>}
         {readingMode === 'devotional' ? <BibleDevotionals key={userId} userId={userId} sessionId={sessionId} onReady={onDevotionalReady} onReward={refresh}
           rewards={<><ClaimAction seconds={seconds} busy={claimBusy} onClaim={() => void claimReward()} placement="bottom" receipt={claimReceipt} />
             <BibleStreak streak={state?.daily_streak} busy={streakBusy} receipt={streakReceipt} error={streakError} onClaim={() => void claimStreak()} placement="bottom" /></>} /> : <BibleFullscreen title={chapterLabel(passage)} controlRef={bibleFullscreen}
            rewardReady={seconds >= CAP_SECONDS} rewardBusy={claimBusy} onClaimReward={() => void claimReward()}
           audioControls={<BibleAudioPlayer
              chapterKey={bookId ? `${bookId}:${chapterNumber}:${translation}` : `no-chapter:${translation}`}
              chapterTitle={passage ? `${passage.book.name}, chapter ${passage.chapter}` : ''}
              verses={passage?.verses ?? []}
               translation={passage?.translation ?? bibleTranslationLabel(translation)}
              progressOwnerId={userId}
              ready={Boolean(readingReady && passage?.book.id === bookId && passage.chapter === chapterNumber)}
             loadError={passageError}
             onNextChapter={advanceAudioChapter}
             onActivity={registerActivity}
              onPlaybackChange={onAudioPlaybackChange}
              onVerseChange={onAudioVerseChange}
               onRegisterVerseStarter={registerAudioVerseStarter}
           />}
          previous={chapterNumber > 1 ? () => changeChapter(chapterNumber - 1) : undefined}
           next={hasNextChapter ? advanceAudioChapter : undefined}>
        <article ref={reader} className="bible-card bible-reading" aria-live="polite">
          {passageLoading ? <>
            <div className="bible-reading-head"><div className="bible-skeleton" style={{ width: 180, height: 11 }} /><div className="bible-skeleton" style={{ width: 220, height: 32, marginTop: 12 }} /></div>
            <div className="bible-loading-lines" aria-label="Loading passage"><div className="bible-skeleton" /><div className="bible-skeleton" /><div className="bible-skeleton" /><div className="bible-skeleton" /></div>
          </> : passage ? <>
             {seconds < CAP_SECONDS && <ClaimAction seconds={seconds} busy={claimBusy} onClaim={() => void claimReward()} placement="bottom" receipt={claimReceipt} />}
            <div className="bible-passage-content">
            <header className="bible-reading-head">
              <div className="bible-reading-title-row">
                <div><div className="bible-card-kicker">Current reading</div><h2 tabIndex={-1} data-testid="text-bible-chapter-heading">{chapterLabel(passage)}</h2><p>{passage.book.testament} Testament · {passage.verses.length} verses</p>{selectedVerse && <p role="status" data-testid="text-bible-random-reference">Random verse: {chapterLabel(passage)}:{selectedVerse}</p>}</div>
                <div className="bible-text-label"><BookOpen size={14} />{passage.translation}</div>
              </div>
            </header>
            {passage.verses.length ? <div className="bible-verses" data-testid="list-bible-verses">
              {passage.verses.map(({ verse, text }) => {
                const favorite = profileNotes.state?.favorite_verses.some(saved =>
                  saved.book_id === passage.book.id && saved.chapter === passage.chapter && saved.verse === verse &&
                  saved.translation === passage.translation) ?? false;
                const reference = `${passage.book.name} ${passage.chapter}:${verse}`;
                return <div tabIndex={selectedVerse === verse ? -1 : undefined}
                  className={`bible-verse${selectedVerse === verse ? ' bible-verse-selected' : ''}${audioVerse === verse ? ' bible-verse-audio-active' : ''}`}
                  aria-current={audioVerse === verse ? 'location' : undefined} key={verse}
                  data-testid={`text-bible-verse-${verse}`}>
                  <span className="bible-verse-num" aria-label={`Verse ${verse}`}>{verse}</span>
                  <span>{text}</span>
                  <span className="bible-verse-actions">
                    <button className={`bible-verse-favorite${favorite ? ' is-favorite' : ''}`} type="button"
                      aria-pressed={favorite} disabled={!profileNotes.state || profileNotes.busy}
                      aria-label={`${favorite ? 'Remove' : 'Add'} ${reference} ${favorite ? 'from' : 'to'} favorite verses`}
                      data-testid={`favorite-bible-verse-${passage.book.id}-${passage.chapter}-${verse}`}
                      onClick={() => {
                        setVerseFavoriteError('');
                        void profileNotes.toggleVerse({
                          book_id: passage.book.id, chapter: passage.chapter, verse,
                          translation: passage.translation_id, enabled: !favorite,
                        })
                          .catch(error => setVerseFavoriteError(playerErrorMessage(error, 'Could not save this verse.')));
                      }}>
                      <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
                    </button>
                    <button className={`bible-verse-audio${audioVerse === verse ? ' is-active' : ''}`} type="button"
                      aria-label={`Start audio at ${reference}`} aria-pressed={audioVerse === verse}
                      disabled={!audioVerseStarter || !readingReady}
                      data-testid={`listen-bible-verse-${passage.book.id}-${passage.chapter}-${verse}`}
                      onClick={() => audioVerseStarter?.(verse)}>
                      <Headphones size={16} aria-hidden="true" />
                    </button>
                  </span>
                </div>;
              })}
            </div> : <div className="bible-status" role="status" style={{ margin: 20 }}><BookMarked size={15} />No verses were returned for this chapter.</div>}
            <footer className="bible-copyright">
              <strong>{passage.translation}</strong>
              <span>{passage.copyright_notice}</span>
              <a href={passage.source_url} target="_blank" rel="noreferrer" data-testid="link-bible-source">Translation and copyright information</a>
            </footer>
            <nav className="bible-bottom-chapter-nav" aria-label="Chapter navigation">
              <button type="button" className="bible-chapter-step" onClick={() => changeChapter(chapterNumber - 1)}
                disabled={chapterNumber <= 1} data-testid="button-bible-previous-bottom">
                <ArrowLeft size={16} aria-hidden="true" /> Previous chapter
              </button>
              <button type="button" className="bible-chapter-step" onClick={advanceAudioChapter}
                disabled={!hasNextChapter} data-testid="button-bible-next-bottom">
                Next chapter <ArrowRight size={16} aria-hidden="true" />
              </button>
            </nav>
            </div>
            <BibleStreak streak={state?.daily_streak} busy={streakBusy} receipt={streakReceipt} error={streakError} onClaim={() => void claimStreak()} placement="bottom" />
          </> : passageError ? <div className="bible-status error" role="alert" style={{ margin: 20 }} data-testid="status-bible-passage-error"><AlertCircle size={16} /><span>{passageError}<button className="bible-action secondary" type="button" style={{ width: 'auto', minHeight: 34, marginTop: 9 }} onClick={() => { setChapterAttempt((attempt) => attempt + 1); registerActivity(); }} data-testid="button-bible-passage-retry"><RefreshCw size={13} /> Retry passage</button></span></div>
            : <div className="bible-status" role="status" style={{ margin: 20 }}><BookOpen size={16} />Choose a book and chapter to begin reading.</div>}
        </article></BibleFullscreen>}
      </section>
    </div>}
    <section className="bible-trivia-entry" aria-label="Bible Trivia game" data-testid="box-bible-trivia-entry">
      <Link href="/minigames/bible-trivia" className="bible-trivia-entry-link" data-testid="link-bible-hub-trivia">
        <span className="bible-trivia-entry-icon" aria-hidden="true"><BookOpen size={19} /></span>
        <span className="bible-trivia-entry-copy">
          <span className="eyebrow">Solo · 30 seconds per answer</span>
          <strong>Bible Trivia</strong>
          <span>Choose from 20 sets across Normal and Hard Trivia, including True or False and Who Said This? Hard answers earn double rewards. Review each answer before continuing. Seven correct answers in a row restores a heart; three misses end your run.</span>
        </span>
        <ArrowRight size={19} aria-hidden="true" />
      </Link>
    </section>
  </div>
      <footer className="bible-inspired-footer" aria-hidden="true">
        <span>BEAST FUSION · BIBLE HUB</span>
        <span>READ AT YOUR OWN PACE</span>
      </footer>
      </div>
    </div>
  </div>;
}

function BlessedCrateTriadPreview({ card }: { card: BlessedCrateCard }) {
  const triggerCard = <SpecimenCard
    item={card}
    testId={`card-bible-blessed-triad-trigger-${card.id}`}
    className="bible-triad-preview-card"
  />;
  const largeCard = <SpecimenCard
    item={card}
    testId={`card-bible-blessed-triad-large-${card.id}`}
    className="bible-triad-preview-large"
    eagerArtwork
  />;
  return <div className="bible-triad-preview" data-testid="panel-bible-blessed-triad-preview">
    <RewardCardPreview
      item={card}
      autoOpen
      testId={`button-bible-blessed-triad-preview-${card.id}`}
      className="bible-triad-preview-trigger"
      previewLabel={<span className="bible-triad-preview-label">Blessed Crate reward · Mythic Triad</span>}
      largePreview={largeCard}
    >
      {triggerCard}
    </RewardCardPreview>
  </div>;
}

export function CrateReceipt({ outcome }: { outcome: BlessedCrateOutcome }) {
  if (outcome.outcome === 'unavailable') return <div className="bible-outcome" role="status" data-testid="status-bible-crate-outcome"><strong>Your reward is safe</strong><p>{playerErrorMessage(outcome.message, 'The crate could not be opened. Please try again.')}</p></div>;
  if (outcome.outcome === 'all_rewards') return <div className="bible-outcome" role="status" data-testid="status-bible-crate-outcome">
    <strong>All three rewards awarded</strong>
    <BlessedCrateTriadPreview card={outcome.card} />
    <ul><li>{outcome.coins.toLocaleString()} coins added to your account</li><li>{outcome.variant_tokens.toLocaleString()} Variant Tokens added to your account</li>{outcome.bonus_cosmetic && <li>Bonus random cosmetic: {outcome.bonus_cosmetic.name} added to your collection</li>}</ul>
    <p>Cloudflare artwork is generating and will appear in Collection when ready. You can submit replacement art for admin approval.</p>
  </div>;
  if (outcome.outcome === 'triple_fusion') return <div className="bible-outcome" role="status" data-testid="status-bible-crate-outcome">
    <strong>Triple-element Mythic Fusion awarded</strong>
    <BlessedCrateTriadPreview card={outcome.card} />
    <p>Cloudflare artwork is generating and will appear in Collection when ready. You can submit replacement art for admin approval.</p>
  </div>;
  if (outcome.outcome === 'coins') return <div className="bible-outcome" role="status" data-testid="status-bible-crate-outcome"><strong>Coins awarded</strong><p>{outcome.coins.toLocaleString()} coins added to your account.</p></div>;
  const quantity = outcome.variant_tokens ?? 1;
  return <div className="bible-outcome" role="status" data-testid="status-bible-crate-outcome"><strong>{quantity.toLocaleString()} variant tokens awarded</strong><p>{quantity.toLocaleString()} variant tokens have been added to your account.</p></div>;
}
