import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ArrowLeft, ArrowRight, BookMarked, BookOpen, Check, Clock3, Gift, LockKeyhole, Maximize, Minimize, Pause, Shuffle, Sparkles, Star } from 'lucide-react';
import './_group.css';

const MAX_SECONDS = 600;
const WEB_SOURCE = 'https://worldenglish.bible/';
const verses = [
  { verse: 1, text: 'Brothers, I couldn’t speak to you as to spiritual, but to fleshly, as to babies in Christ.' },
  { verse: 2, text: 'I fed you with milk, not with solid food; for you weren’t yet ready. Indeed, even now you aren’t ready,' },
  { verse: 3, text: 'for you are still fleshly. For insofar as there is jealousy, strife, and factions among you, aren’t you fleshly, and don’t you walk in the ways of men?' },
  { verse: 4, text: 'For when one says, “I follow Paul,” and another, “I follow Apollos,” aren’t you fleshly?' },
  { verse: 5, text: 'Who then is Apollos, and who is Paul, but servants through whom you believed; and each as the Lord gave to him?' },
  { verse: 6, text: 'I planted. Apollos watered. But God gave the increase.' },
  { verse: 7, text: 'So then neither he who plants is anything, nor he who waters, but God who gives the increase.' },
];
const book = { id: '1-corinthians', name: '1 Corinthians', testament: 'New', chapter_count: 16 };

function labelTime(seconds: number) {
  const safe = Math.min(MAX_SECONDS, Math.max(0, Math.floor(seconds)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function BibleFullscreen({ children, title, previous, next }: {
  children: ReactNode; title: string; previous?: () => void; next?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const nativeEntered = useRef(false);

  const close = () => {
    if (document.fullscreenElement === host.current) void document.exitFullscreen().catch(() => undefined);
    setExpanded(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  useEffect(() => {
    if (!expanded) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus();
    const change = () => {
      if (document.fullscreenElement === host.current) nativeEntered.current = true;
      else if (nativeEntered.current) {
        nativeEntered.current = false;
        setExpanded(false);
        requestAnimationFrame(() => button.current?.focus());
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab' && host.current) {
        const targets = Array.from(host.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], select:not(:disabled), [tabindex="0"]',
        ));
        const first = targets[0], last = targets.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('fullscreenchange', change);
    document.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('fullscreenchange', change);
      document.removeEventListener('keydown', key);
      if (document.fullscreenElement === host.current) void document.exitFullscreen().catch(() => undefined);
      nativeEntered.current = false;
    };
  }, [expanded]);

  const open = () => {
    flushSync(() => setExpanded(true));
    if (host.current?.requestFullscreen && document.fullscreenEnabled) {
      void host.current.requestFullscreen().catch(() => undefined);
    }
  };
  const toolbar = <div className="bible-fullscreen-toolbar">
    <strong>{title}</strong>
    {expanded && <div className="bible-fullscreen-steps">
      <button type="button" className="bible-chapter-step" onClick={previous} disabled={!previous} aria-label="Previous chapter"><ArrowLeft size={18} /></button>
      <button type="button" className="bible-chapter-step" onClick={next} disabled={!next} aria-label="Next chapter"><ArrowRight size={18} /></button>
    </div>}
    <button ref={button} type="button" className="bible-chapter-step" onClick={expanded ? close : open} aria-expanded={expanded}>
      {expanded ? <Minimize size={18} /> : <Maximize size={18} />}{expanded ? 'Exit full screen' : 'Full screen'}
    </button>
  </div>;
  return expanded ? createPortal(
    <div ref={host} className="bible-page bible-fullscreen-reader" role="dialog" aria-modal="true" aria-label="Full-screen Bible reader">
      {toolbar}<div className="bible-fullscreen-content">{children}</div>
    </div>, document.body,
  ) : <div className="bible-reader-shell">{toolbar}{children}</div>;
}

export function Current() {
  const [chapter, setChapter] = useState(3);
  const [seconds, setSeconds] = useState(212);
  const [claimedStreak, setClaimedStreak] = useState(true);
  const [streakReceipt, setStreakReceipt] = useState('');
  const [claimsTowardCrate, setClaimsTowardCrate] = useState(3);
  const [crates, setCrates] = useState(0);
  const [crateOutcome, setCrateOutcome] = useState('');
  const [claimReceipt, setClaimReceipt] = useState(false);
  const [selectedVerse, setSelectedVerse] = useState<number | null>(null);
  const [favoriteVerses, setFavoriteVerses] = useState<number[]>([6]);
  const [favoritePassages, setFavoritePassages] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const reader = useRef<HTMLElement>(null);
  const passageKey = `1-corinthians-${chapter}`;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (active) setSeconds(value => Math.min(MAX_SECONDS, value + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => {
    if (seconds >= MAX_SECONDS) setActive(false);
  }, [seconds]);

  const changeChapter = (next: number) => {
    setChapter(Math.min(book.chapter_count, Math.max(1, next)));
    setSelectedVerse(null);
  };
  const random = (kind: 'verse' | 'chapter') => {
    if (kind === 'chapter') changeChapter(Math.floor(Math.random() * book.chapter_count) + 1);
    else {
      setSelectedVerse(Math.floor(Math.random() * verses.length) + 1);
      reader.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };
  const claimReward = () => {
    if (seconds < MAX_SECONDS) return;
    setSeconds(0);
    setActive(true);
    setClaimReceipt(true);
    if (claimsTowardCrate + 1 >= 6) {
      setCrates(value => value + 1);
      setClaimsTowardCrate(0);
    } else setClaimsTowardCrate(value => value + 1);
  };
  const openCrate = () => {
    if (!crates) return;
    const outcomes = ['1,500 coins added to your account.', 'One variant token has been added to your account.', 'A Mythic animal card has been awarded.'];
    setCrateOutcome(outcomes[Math.floor(Math.random() * outcomes.length)]);
    setCrates(value => value - 1);
  };
  const toggleVerse = (verse: number) => setFavoriteVerses(saved =>
    saved.includes(verse) ? saved.filter(item => item !== verse) : [...saved, verse],
  );
  const isPassageFavorite = favoritePassages.includes(passageKey);
  const claimsProgress = Math.min(6, claimsTowardCrate);
  const progressPercent = Math.min(100, (seconds / MAX_SECONDS) * 100);
  const streakClaim = () => {
    setClaimedStreak(true);
    setStreakReceipt('Day 5 claimed: +500 coins.');
  };
  const claimAction = (placement: 'top' | 'bottom') => <div className={placement === 'bottom' ? 'bible-bottom-claim' : ''}>
    <button className="bible-action" type="button" onClick={claimReward} disabled={seconds < MAX_SECONDS}>
      {seconds >= MAX_SECONDS ? <Gift size={15} /> : <LockKeyhole size={15} />}
      {seconds >= MAX_SECONDS ? 'Claim 100 XP + 100 coins' : `Reading reward · ${labelTime(seconds)} / 10:00`}
    </button>
    <p className="bible-progress-note">
      {seconds >= MAX_SECONDS ? 'Your 10-minute reading reward is ready. Claim it to begin another session.' : 'At 10:00, reading pauses until you manually claim 100 account XP and 100 coins.'}
    </p>
  </div>;

  return <div className="bible-preview-shell">
    <div className="bible-page" data-testid="page-bible">
      <header className="bible-masthead">
        <div>
          <div className="eyebrow">Quiet hours · field journal</div>
          <h1>Bible Hub</h1>
          <p className="subhead">A quiet place to read, return to your last passage, and take a little time apart from the field.</p>
        </div>
        <div className="bible-edition"><BookOpen size={15} aria-hidden="true" /> World English Bible (WEB)</div>
      </header>
      <div className="bible-workspace">
        <aside className="bible-sidebar" aria-label="Reading and reward controls">
          <section className="bible-card bible-controls">
            <div className="bible-card-kicker">Find your place</div>
            <label className="bible-field"><span>Book</span><select className="bible-select" value={book.id} onChange={() => undefined} aria-label="Book">
              <option value={book.id}>1 Corinthians</option>
            </select></label>
            <label className="bible-field"><span>Chapter</span><select className="bible-select" value={chapter} onChange={event => changeChapter(Number(event.target.value))} data-testid="select-bible-chapter">
              {Array.from({ length: book.chapter_count }, (_, index) => index + 1).map(number => <option key={number} value={number}>Chapter {number}</option>)}
            </select></label>
            <div className="bible-chapter-row">
              <button type="button" className="bible-chapter-step" onClick={() => changeChapter(chapter - 1)} disabled={chapter <= 1}><ArrowLeft size={14} /> Previous</button>
              <button type="button" className="bible-chapter-step" onClick={() => changeChapter(chapter + 1)} disabled={chapter >= book.chapter_count}>Next <ArrowRight size={14} /></button>
            </div>
            <div className="bible-random-row">
              <button type="button" className="bible-action secondary" onClick={() => random('verse')}><Shuffle size={15} />Random Verse</button>
              <button type="button" className="bible-action secondary" onClick={() => random('chapter')}><Shuffle size={15} />Random Chapter</button>
            </div>
          </section>

          <section className="bible-card bible-streak" aria-label="Daily Bible streak">
            <div className="bible-card-heading"><Gift size={18} /><h2>Time with the Lord</h2></div>
            <p className="bible-progress-note">Read for one eligible minute each day, then claim your streak reward.</p>
            <ol className="bible-streak-days" aria-label="Seven-day reward cycle">
              {Array.from({ length: 7 }, (_, index) => index + 1).map(day => <li key={day} className={`${day <= 4 ? 'done' : ''} ${day === 5 ? 'current' : ''}`}>
                <span>Day {day}{day <= 4 && <Check size={12} aria-label="Claimed" />}</span>
                <strong>{day * 100}</strong><small>coins{day === 7 && <><br />+1 variant token</>}</small>
              </li>)}
            </ol>
            <p className="bible-progress-note">Day 5 · {claimedStreak ? 'Claimed today' : '60/60 eligible seconds'}</p>
            <button type="button" className="bible-action" disabled={claimedStreak} onClick={streakClaim}>
              {claimedStreak ? 'Claimed · return tomorrow' : 'Claim 500 coins'}
            </button>
            {streakReceipt && <p className="bible-progress-note" role="status">{streakReceipt}</p>}
            <p className="bible-progress-note">Days reset at midnight UTC. Missing a daily claim resets the streak; after Day 7, a new cycle begins. Separate from ten-minute reading rewards.</p>
          </section>

          <section className="bible-card bible-meter-card" aria-labelledby="bible-time-heading">
            <div className="bible-card-kicker" id="bible-time-heading">Reading time</div>
            <div className="bible-meter-head"><strong className="bible-meter-time" data-testid="text-bible-reading-time">{labelTime(seconds)}</strong><span className="bible-meter-cap">10 minute cap</span></div>
            <div className="bible-meter-track" role="progressbar" aria-label="Progress to reading reward" aria-valuemin={0} aria-valuemax={MAX_SECONDS} aria-valuenow={Math.min(MAX_SECONDS, seconds)}><div className="bible-meter-fill" style={{ width: `${progressPercent}%` }} /></div>
            <div className="bible-meter-foot"><span>{seconds >= MAX_SECONDS ? 'Claim available' : 'Progress to claim'}</span><span>10:00</span></div>
            <div className="bible-pending"><Clock3 size={15} /><span>Pending reward: 100 account XP + 100 coins when the timer reaches 10:00.</span></div>
            {claimAction('top')}
            {claimReceipt && <p className="bible-progress-note">Last claim: +100 account XP · +100 coins · Level 12.</p>}
            <p className="bible-progress-note">Activity checks discourage idling; reading pauses after 90 seconds without activity.</p>
          </section>

          <section className="bible-card bible-crate-card" aria-labelledby="bible-crate-heading">
            <div className="bible-crate-title"><Gift size={17} /><h2 id="bible-crate-heading">Blessed Crates</h2></div>
            <div className="bible-crate-count" data-testid="text-bible-sealed-crates">{crates} <span>sealed</span></div>
            <div className="bible-card-kicker">One crate every six successful claims</div>
            <div className="bible-meter-track" role="progressbar" aria-label="Progress toward next Blessed Crate" aria-valuemin={0} aria-valuemax={6} aria-valuenow={claimsProgress}><div className="bible-meter-fill" style={{ width: `${(claimsProgress / 6) * 100}%` }} /></div>
            <p className="bible-progress-note">{claimsProgress} of 6 successful claims toward your next Blessed Crate.</p>
            <ul className="bible-odds" aria-label="Blessed Crate exact outcomes">
              <li><strong>1/3</strong><span>One Mythic animal card · 20% duplicate chance</span></li>
              <li><strong>1/3</strong><span>1,500 coins</span></li>
              <li><strong>1/3</strong><span>One variant token</span></li>
            </ul>
            <p className="bible-progress-note">The Mythic reward is one random eligible Mythic animal. Its duplicate roll is 20%; if either the new-card or duplicate pool is empty, it uses the available pool. The Mythic card, 1,500 coins and variant token outcomes are equally likely. Variant tokens use the existing Ranked reward redemption.</p>
            <button className="bible-action secondary" type="button" disabled={!crates} onClick={openCrate}>
              {crates ? <Sparkles size={15} /> : <LockKeyhole size={15} />}{crates ? 'Open Blessed Crate' : 'No sealed crate to open'}
            </button>
            {crateOutcome && <div className="bible-outcome" role="status"><strong>Blessed Crate opened</strong><p>{crateOutcome}</p></div>}
          </section>
        </aside>
        <section aria-label="Bible passage">
          <BibleFullscreen title={`${book.name} ${chapter}`}
            previous={chapter > 1 ? () => changeChapter(chapter - 1) : undefined}
            next={chapter < book.chapter_count ? () => changeChapter(chapter + 1) : undefined}>
            <article ref={reader} className="bible-card bible-reading" aria-live="polite">
              <header className="bible-reading-head">
                <div className="bible-reading-title-row">
                  <div>
                    <div className="bible-card-kicker">Current reading</div>
                    <h2 tabIndex={-1} data-testid="text-bible-chapter-heading">{book.name} {chapter}</h2>
                    <p>{book.testament} Testament · {verses.length} verses shown</p>
                    {selectedVerse && <p role="status">Random verse: {book.name} {chapter}:{selectedVerse}</p>}
                  </div>
                  <div className="bible-reading-actions">
                    <button type="button" className={`bible-passage-favorite${isPassageFavorite ? ' is-favorite' : ''}`}
                      aria-pressed={isPassageFavorite} aria-label={`${isPassageFavorite ? 'Remove' : 'Add'} ${book.name} ${chapter} ${isPassageFavorite ? 'from' : 'to'} favorite passages`}
                      onClick={() => setFavoritePassages(saved => saved.includes(passageKey) ? saved.filter(item => item !== passageKey) : [...saved, passageKey])}>
                      <BookMarked size={15} />{isPassageFavorite ? 'Saved' : 'Save passage'}
                    </button>
                    <div className="bible-text-label"><BookOpen size={14} />World English Bible (WEB)</div>
                  </div>
                </div>
              </header>
              <div className="bible-verses" data-testid="list-bible-verses">
                {verses.map(({ verse, text }) => {
                  const favorite = favoriteVerses.includes(verse);
                  return <div tabIndex={selectedVerse === verse ? -1 : undefined}
                    className={`bible-verse${selectedVerse === verse ? ' bible-verse-selected' : ''}`} key={verse}
                    data-testid={`text-bible-verse-${verse}`}>
                    <span className="bible-verse-num" aria-label={`Verse ${verse}`}>{verse}</span>
                    <span>{text}</span>
                    <button className={`bible-verse-favorite${favorite ? ' is-favorite' : ''}`} type="button"
                      aria-pressed={favorite} aria-label={`${favorite ? 'Remove' : 'Add'} ${book.name} ${chapter}:${verse} ${favorite ? 'from' : 'to'} favorite verses`}
                      data-testid={`favorite-bible-verse-${verse}`} onClick={() => toggleVerse(verse)}>
                      <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>;
                })}
              </div>
              <footer className="bible-copyright">
                <strong>World English Bible (WEB)</strong>
                <span>The World English Bible is a public domain translation.</span>
                <a href={WEB_SOURCE} target="_blank" rel="noreferrer">Source and public-domain notice</a>
              </footer>
              <div className="bible-bottom-claim">
                <button className="bible-action" type="button" onClick={claimReward} disabled={seconds < MAX_SECONDS}>
                  {seconds >= MAX_SECONDS ? <Gift size={15} /> : <LockKeyhole size={15} />}{seconds >= MAX_SECONDS ? 'Claim 100 XP + 100 coins' : `Reading reward · ${labelTime(seconds)} / 10:00`}
                </button>
                <p className="bible-progress-note">Reading reward · claim manually when the timer reaches 10:00.</p>
              </div>
            </article>
          </BibleFullscreen>
          {!active && <div className="bible-resume" role="status">
            <p><Pause size={14} style={{ verticalAlign: '-3px', marginRight: 5 }} />Reading time is paused. Resume to count only time from now; no offline time is added.</p>
            <button className="bible-action" type="button" onClick={() => setActive(true)}>Resume reading</button>
          </div>}
          {claimReceipt && <div className="bible-status bible-receipt" role="status"><Check size={16} /><span><strong>Claim recorded.</strong> Timer reset. +100 account XP and +100 coins. {claimsTowardCrate === 0 ? 'A Blessed Crate was earned.' : `${6 - claimsTowardCrate} claims until the next Blessed Crate.`}</span></div>}
          <p className="bible-progress-note"><BookMarked size={13} /> Fixture preview: 1 Corinthians chapter 3, World English Bible.</p>
        </section>
      </div>
    </div>
  </div>;
}
