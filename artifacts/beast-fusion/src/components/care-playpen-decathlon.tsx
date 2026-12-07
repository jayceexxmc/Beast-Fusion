import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Award, ChevronDown, Clock3, Info, LoaderCircle, Medal, Play, Star, Trophy } from 'lucide-react';
import type { CardRecord } from '@/lib/beast-db';
import { careDecathlon, type CareDecathlonState } from '@/lib/care-db';
import { decathlonExpiryRefreshKey, decathlonRacerProgress } from '@/lib/care-decathlon-progress';
import decathlonMap from '@assets/file_000000003cec81f9babcba44c7794d56_1793128868171.png';
import type { CarePlaypenPet } from './care-playpen-overlay';
import './care-playpen-decathlon.css';

type PetChoice = Pick<CarePlaypenPet, 'card' | 'nickname' | 'progress'>;

type Props = {
  pet: CarePlaypenPet;
  pets: CarePlaypenPet[];
  renderArt(card: CardRecord, effects?: boolean): ReactNode;
  onBack(): void;
};

const formatTime = (seconds: number) => {
  const safe = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remainder = safe % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;
};

const titleCase = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const placeOrdinal = (place: number) => {
  const lastTwoDigits = place % 100;
  const suffix = lastTwoDigits >= 11 && lastTwoDigits <= 13
    ? 'th'
    : place % 10 === 1 ? 'st' : place % 10 === 2 ? 'nd' : place % 10 === 3 ? 'rd' : 'th';
  return `${place}${suffix}`;
};

function messageForError(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (message.includes('pet slots') || message.includes('already competing')) {
    return 'All your unlocked pet slots are already racing. Choose another pet or wait for a race to finish.';
  }
  if (message.includes('assigned care den pet')) return 'Choose a pet assigned to your Care Den.';
  if (message.includes('eligible pet racers')) return 'There are no eligible pets to fill this race yet. Please try again later.';
  return 'The Decathlon could not load. Please try again.';
}

export function CarePlaypenDecathlon({ pet, pets, renderArt, onBack }: Props) {
  const [selectedCardId, setSelectedCardId] = useState(pet.card.id);
  const selectedPet: PetChoice = pets.find((choice) => choice.card.id === selectedCardId) ?? pet;
  const petName = selectedPet.nickname || selectedPet.card.pet_nickname || selectedPet.card.name;
  const [state, setState] = useState<CareDecathlonState | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modal, setModal] = useState<'info' | 'rewards' | null>(null);
  const [showEventPanel, setShowEventPanel] = useState(false);
  const [artPreview, setArtPreview] = useState<{ card: CardRecord; name: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [expiryRefreshTick, setExpiryRefreshTick] = useState(0);
  const expiryRefreshState = useRef<{ key: string; attempts: number } | null>(null);
  const expiryRefreshInFlight = useRef<{ key: string; token: object } | null>(null);

  const syncState = useCallback((next: CareDecathlonState) => {
    setState(next);
    const serverTimeMs = Date.parse(next.server_time);
    setServerOffsetMs(Number.isFinite(serverTimeMs) ? serverTimeMs - Date.now() : 0);
  }, []);

  useEffect(() => {
    let active = true;
    setState(null);
    setServerOffsetMs(0);
    setError('');
    const refresh = async (initial = false) => {
      if (initial) setLoading(true);
      try {
        const next = await careDecathlon('state', selectedPet.card.id);
        if (active) {
          syncState(next);
          setError('');
        }
      } catch (cause) {
        if (active) setError(messageForError(cause));
      } finally {
        if (active && initial) setLoading(false);
      }
    };
    void refresh(true);
    return () => {
      active = false;
    };
  }, [selectedPet.card.id, syncState]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const refreshOnReturn = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      if (expiryRefreshState.current) expiryRefreshState.current.attempts = 0;
      setExpiryRefreshTick((tick) => tick + 1);
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, []);

  const joinRace = async () => {
    if (joining) return;
    setJoining(true);
    setError('');
    try {
      syncState(await careDecathlon('join', selectedPet.card.id));
    } catch (cause) {
      setError(messageForError(cause));
    } finally {
      setJoining(false);
    }
  };

  const event = state?.event ?? null;
  const serverNow = now + serverOffsetMs;
  const secondsRemaining = event?.status === 'running'
    ? Math.max(0, Math.ceil((Date.parse(event.ends_at) - serverNow) / 1000))
    : 0;
  const running = event?.status === 'running';
  const dueEventKey = event
    ? decathlonExpiryRefreshKey(event, serverNow)
    : null;
  const expiryRequestKey = dueEventKey
    ? `${selectedPet.card.id}:${dueEventKey}`
    : null;

  useEffect(() => {
    if (!expiryRequestKey || !event?.id || expiryRefreshInFlight.current?.key === expiryRequestKey) return;
    if (!expiryRefreshState.current || expiryRefreshState.current.key !== expiryRequestKey) {
      expiryRefreshState.current = { key: expiryRequestKey, attempts: 0 };
    }
    const attempt = expiryRefreshState.current.attempts + 1;
    if (attempt > 3) return;
    expiryRefreshState.current.attempts = attempt;
    const requestToken = {};
    expiryRefreshInFlight.current = { key: expiryRequestKey, token: requestToken };

    let active = true;
    let retryTimer: number | undefined;
    const scheduleRetry = () => {
      retryTimer = window.setTimeout(() => setExpiryRefreshTick((tick) => tick + 1), 1000);
    };

    void careDecathlon('state', selectedPet.card.id)
      .then((next) => {
        if (!active) return;
        syncState(next);
        setError('');
        const stillDue = next.event?.id === event.id
          && decathlonExpiryRefreshKey(next.event, Date.parse(next.server_time)) !== null;
        if (stillDue && attempt < 3) scheduleRetry();
        else if (stillDue) setError('Race results are still processing. Reopen the event shortly.');
      })
      .catch((cause) => {
        if (!active) return;
        setError(messageForError(cause));
        if (attempt < 3) scheduleRetry();
      })
      .finally(() => {
        if (expiryRefreshInFlight.current?.token === requestToken) expiryRefreshInFlight.current = null;
      });

    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      if (expiryRefreshInFlight.current?.token === requestToken) expiryRefreshInFlight.current = null;
    };
  }, [event?.id, expiryRefreshTick, expiryRequestKey, selectedPet.card.id, syncState]);

  const openEventPanel = async () => {
    setShowEventPanel(true);
    setLoading(true);
    setError('');
    try {
      syncState(await careDecathlon('state', selectedPet.card.id));
    } catch (cause) {
      setError(messageForError(cause));
    } finally {
      setLoading(false);
    }
  };

  return <section className="playpen-decathlon" aria-label="Care Den Decathlon">
    <div className="decathlon-map-art" style={{ backgroundImage: `url("${decathlonMap}")` }} aria-hidden="true" />
    <div className="decathlon-screen-shade" aria-hidden="true" />
    <div className="decathlon-screen-content">
      <header className="decathlon-topbar">
        <button type="button" className="decathlon-icon-button" onClick={onBack} aria-label="Back to Playpen">
          <ArrowLeft aria-hidden="true" />
        </button>
        <div className="decathlon-brand">
          <h2>Decathlon</h2>
        </div>
        <button type="button" className="decathlon-medal-balance" onClick={() => setModal('rewards')} aria-label={`${state?.medal_balance ?? 0} medals. Open medal rewards.`}>
          <Medal aria-hidden="true" /><strong>{(state?.medal_balance ?? 0).toLocaleString()}</strong><span>MEDALS</span>
        </button>
      </header>

      {showEventPanel ? <div className="decathlon-event-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowEventPanel(false); }}>
      <section className="decathlon-event-panel" role="dialog" aria-modal="true" aria-label="Decathlon race details">
      <button type="button" className="btn secondary decathlon-popup-close" onClick={() => setShowEventPanel(false)} aria-label="Back to Decathlon"><ArrowLeft aria-hidden="true" />Back</button>
      <div className="decathlon-main">
        <div className="decathlon-pet-select">
          <span className="decathlon-pet-art">{renderArt(selectedPet.card, false)}</span>
          <div className="decathlon-pet-info">
            <span className="decathlon-eyebrow">YOUR RACER · LEVEL {selectedPet.progress.level}</span>
            <strong>{petName}</strong>
            <span>{state?.active_entries ?? 0}/{state?.max_active_entries ?? pets.length} pet slots racing</span>
          </div>
          <button type="button" className="decathlon-select-button" onClick={() => setPickerOpen((open) => !open)} aria-expanded={pickerOpen}>
            Your Pet <ChevronDown aria-hidden="true" />
          </button>
        </div>

        {pickerOpen && <div className="decathlon-pet-picker" role="listbox" aria-label="Choose a pet to compete">
          {pets.map((choice) => {
            const name = choice.nickname || choice.card.pet_nickname || choice.card.name;
            const selected = choice.card.id === selectedPet.card.id;
            return <button
              key={choice.card.id}
              type="button"
              role="option"
              aria-selected={selected}
              className={selected ? 'is-selected' : ''}
              onClick={() => {
                setSelectedCardId(choice.card.id);
                setPickerOpen(false);
              }}
            >
              <span className="decathlon-picker-art">{renderArt(choice.card, false)}</span>
              <span><strong>{name}</strong><small>Level {choice.progress.level}</small></span>
              {selected && <Star aria-hidden="true" />}
            </button>;
          })}
        </div>}

        {event ? <section className="decathlon-race-card" aria-label={`${event.sport} race standings`}>
          <div className="decathlon-race-heading">
            <div>
              <span className="decathlon-eyebrow">{running ? 'RACE IN PROGRESS' : 'EVENT RESULTS'}</span>
              <h3>{event.sport}</h3>
              <p>{titleCase(event.primary_stat)} + Luck bonus · 10 racers</p>
            </div>
            <div className={`decathlon-countdown${running ? '' : ' is-finished'}`} aria-live="polite">
              {running ? <Clock3 aria-hidden="true" /> : <Trophy aria-hidden="true" />}
              <strong>{running ? formatTime(secondsRemaining) : 'Finished'}</strong>
              {running && <span>remaining</span>}
            </div>
          </div>

          {!running && <button type="button" className="decathlon-play-button" onClick={() => void joinRace()} disabled={joining || loading || state?.available_entries === 0}>
            {joining ? <LoaderCircle className="decathlon-spinner" aria-hidden="true" /> : <Play aria-hidden="true" />}
            {joining ? 'Joining…' : state?.available_entries === 0 ? 'All pet slots racing' : 'Enter another event'}
          </button>}

          {event.placement && <div className="decathlon-result-banner" role="status">
            <Trophy aria-hidden="true" />
            <span><strong>{titleCase(`${event.placement}${event.placement === 1 ? 'st' : event.placement === 2 ? 'nd' : event.placement === 3 ? 'rd' : 'th'} place`)}</strong>
              <small>+{event.medals_awarded} medals · your medal balance is {(state?.medal_balance ?? 0).toLocaleString()}</small></span>
          </div>}

          <section className="decathlon-course" aria-label={`${event.sport} ten-lane course`} data-testid="decathlon-course">
            <div className="decathlon-course-heading">
              <span>START</span>
              <strong>{running ? 'CHECK-IN STANDINGS' : 'FINAL PLACES'}</strong>
              <span>FINISH</span>
            </div>
            <div className="decathlon-course-lanes">
              {event.racers.map((racer, index) => {
                const card = racer.is_mine ? selectedPet.card : racer.card;
                const progress = decathlonRacerProgress(event, racer, index, event.racers.length, serverNow);
                const place = racer.place ?? index + 1;
                const runnerInset = racer.is_mine ? 20 : 18;
                return <div
                  key={racer.id}
                  className={`decathlon-course-lane${racer.is_mine ? ' is-mine' : ''}`}
                  role="img"
                  aria-label={`${racer.name}, ${placeOrdinal(place)} place, ${progress.toFixed(1)} percent through the course`}
                  data-testid={`decathlon-course-lane-${racer.id}`}
                >
                  <span className="decathlon-course-rank" title={`${placeOrdinal(place)} place`}>{placeOrdinal(place)}</span>
                  <span className="decathlon-course-name" title={racer.name}>{racer.name}</span>
                  <span className="decathlon-course-rail">
                    <span className="decathlon-course-progress" style={{ width: `${progress}%` }} />
                    <span className="decathlon-course-runner" style={{ left: `clamp(${runnerInset}px, ${progress}%, calc(100% - ${runnerInset}px))` }}>
                      <span className="decathlon-course-art">{renderArt(card, false)}</span>
                    </span>
                  </span>
                  <span className="decathlon-course-percent">{progress.toFixed(1)}%</span>
                </div>;
              })}
            </div>
            <small className="decathlon-course-note">Racers move with the countdown; standings refresh when you reopen the race.</small>
          </section>

          <ol className="decathlon-racer-list">
            {event.racers.map((racer, index) => {
              const card = racer.is_mine ? selectedPet.card : racer.card;
              const progress = decathlonRacerProgress(event, racer, index, event.racers.length, serverNow);
              const place = racer.place ?? index + 1;
              return <li key={racer.id} className={`decathlon-racer${racer.is_mine ? ' is-mine' : ''}${racer.is_bot ? ' is-bot' : ''}`}>
                <span className="decathlon-rank" title={`${placeOrdinal(place)} place`}>{placeOrdinal(place)}</span>
                <button
                  type="button"
                  className="decathlon-racer-art"
                  onClick={() => setArtPreview({ card, name: racer.name })}
                  aria-label={`Enlarge ${racer.name}'s pet art`}
                  title={`View ${racer.name}'s pet art`}
                >{renderArt(card, false)}</button>
                <span className="decathlon-racer-details">
                  <span className="decathlon-racer-name">{racer.name}{racer.is_mine && <b>YOU</b>}</span>
                  <span className="decathlon-racer-meta">{racer.is_bot ? 'Offline rival' : 'Player'} · {racer.primary_stat_points} {titleCase(event.primary_stat)} · {racer.luck_points} Luck</span>
                  <span className="decathlon-progress" role="progressbar" aria-label={`${racer.name} race progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
                    <i style={{ width: `${progress}%` }} />
                  </span>
                </span>
                <span className="decathlon-racer-result">
                  {event.status === 'finished'
                    ? racer.is_bot
                      ? <><strong>{placeOrdinal(place)}</strong><small>Offline rival</small></>
                      : <><strong>{placeOrdinal(place)}</strong><small>+{racer.medals_awarded} medals</small><small>+{racer.pet_xp_awarded.toLocaleString()} Pet XP</small></>
                    : <><strong>{racer.odds_pct.toFixed(1)}%</strong><small>odds</small></>}
                </span>
              </li>;
            })}
          </ol>

          <div className="decathlon-race-footnote">
            {running ? 'Medals and Pet XP are awarded when the one-hour event ends. Open Decathlon again later to check updated standings.' : 'This result and Pet XP are saved to your account.'}
          </div>
        </section> : <section className="decathlon-intro-card">
          <span className="decathlon-intro-icon"><Award aria-hidden="true" /></span>
          <div>
            <span className="decathlon-eyebrow">ONE-HOUR PET EVENTS</span>
            <h3>Ready for a random sport?</h3>
            <p>Your pet races against offline rivals modeled on real Care Den pets. Each event picks a sport and a training stat; Luck adds a bonus to every race.</p>
          </div>
          <button type="button" className="decathlon-play-button" onClick={() => void joinRace()} disabled={joining || loading || state?.available_entries === 0}>
            {joining ? <LoaderCircle className="decathlon-spinner" aria-hidden="true" /> : <Play aria-hidden="true" />}
            {joining ? 'Joining…' : loading ? 'Loading…' : state?.available_entries === 0 ? 'All pet slots racing' : 'Play a random sport'}
          </button>
          <small className="decathlon-entry-note">Each pet can enter once per active race, up to your unlocked pet slots.</small>
        </section>}

        {error && <div className="decathlon-error" role="alert">{error}</div>}
        {loading && !state && <div className="decathlon-loading" role="status"><LoaderCircle className="decathlon-spinner" aria-hidden="true" />Loading your race record…</div>}
      </div>
      </section>
      </div> : <section className="decathlon-map-landing" aria-label="Decathlon Island">
        <div className="decathlon-map-copy">
          <span className="decathlon-map-eyebrow">CARE DEN · SPORTS ISLAND</span>
          <h3>{event?.status === 'running' ? event.sport : 'Decathlon Island'}</h3>
          <p>{event?.status === 'running'
            ? 'Your pets are racing now. Open the event panel to follow the standings.'
            : 'Ten pets enter a random sport. Each one-hour event awards medals by finish.'}</p>
        </div>
        <div className="decathlon-map-actions">
        <button type="button" className="decathlon-map-compete" onClick={() => void openEventPanel()} disabled={loading}>
          {loading && !event ? 'Loading…' : event?.status === 'running' ? 'View race' : event?.status === 'finished' ? 'View results' : 'Compete'}
          </button>
          <span className="decathlon-map-slots">{state?.active_entries ?? 0} pets racing · {(state?.medal_balance ?? 0).toLocaleString()} medals</span>
        </div>
      </section>}

      <footer className="decathlon-bottom-bar">
        <button type="button" onClick={() => setModal('rewards')}><Medal aria-hidden="true" />Rewards</button>
        <span>Medal shop coming soon</span>
        <button type="button" onClick={() => setModal('info')}><Info aria-hidden="true" />How to play</button>
      </footer>
      {modal && <div className="decathlon-modal-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
        <section className="decathlon-modal" role="dialog" aria-modal="true" aria-labelledby="decathlon-modal-title">
          <button type="button" className="btn secondary decathlon-modal-close" onClick={() => setModal(null)} aria-label="Back to Decathlon"><ArrowLeft aria-hidden="true" />Back</button>
          {modal === 'rewards' ? <>
            <span className="decathlon-modal-icon"><Medal aria-hidden="true" /></span>
            <span className="decathlon-eyebrow">YOUR MEDAL WALLET</span>
            <h3 id="decathlon-modal-title">{(state?.medal_balance ?? 0).toLocaleString()} medals</h3>
            <p>Medals are saved here for the upcoming exclusive Medal Shop.</p>
            <div className="decathlon-prize-table">
              {Array.from({ length: 10 }, (_, index) => <div key={index}><span>{index + 1}{['st', 'nd', 'rd'][index] ?? 'th'} place</span><strong>{100 - index * 10} medals</strong></div>)}
            </div>
            <p>Medal rewards double on Saturdays and Sundays (Eastern time).</p>
          </> : <>
            <span className="decathlon-modal-icon"><Info aria-hidden="true" /></span>
            <span className="decathlon-eyebrow">DECATHLON RULES</span>
            <h3 id="decathlon-modal-title">How to compete</h3>
            <p>Choose one of your assigned Care Den pets and play. The event randomly selects a sport and a focus stat: Strength, Beauty, Speed, or Endurance. Luck contributes to every event.</p>
            <p>Each race has ten lanes: player pets and offline AI copies of real pets using shared card art. Events last one hour, then the standings award medals automatically.</p>
            <p>1st earns 100 medals, 2nd 90, continuing down to 10 medals for 10th. Medal rewards double on Saturdays and Sundays (Eastern time). Each pet can enter one active race at a time, up to your unlocked pet slots.</p>
          </>}
          <button type="button" className="decathlon-modal-done" onClick={() => setModal(null)}>Got it</button>
        </section>
      </div>}
      {artPreview && <div className="decathlon-art-preview-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setArtPreview(null); }}>
        <section className="decathlon-art-preview" role="dialog" aria-modal="true" aria-label={`${artPreview.name} pet artwork`}>
          <button type="button" className="btn secondary decathlon-modal-close" onClick={() => setArtPreview(null)} aria-label="Back to race"><ArrowLeft aria-hidden="true" />Back</button>
          <div className="decathlon-art-preview-image">{renderArt(artPreview.card, false)}</div>
          <h3>{artPreview.name}</h3>
          <p>Tap outside or close to return to the race.</p>
        </section>
      </div>}
    </div>
  </section>;
}

export default CarePlaypenDecathlon;
