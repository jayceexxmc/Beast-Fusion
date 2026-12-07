import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, Pause, Play, Square } from 'lucide-react';
import { bibleAudioPosition, saveBibleAudioPosition } from '@/lib/bible-db';
import { planAudioSeek, speechTextAtOffset, type SpeechSegment } from './bible-audio-timeline';
import './bible-audio-player.css';

type PlaybackStatus = 'idle' | 'playing' | 'paused';
type BibleAudioVerse = { verse: number; text: string };
type StartVerse = (verse: number) => void;

const SPEECH_CHUNK_LIMIT = 2200;
const ESTIMATED_WORDS_PER_MINUTE = 155;

function splitSpeechText(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const chunks: string[] = [];
  let remaining = normalized;

  while (remaining.length > SPEECH_CHUNK_LIMIT) {
    let cut = remaining.lastIndexOf('. ', SPEECH_CHUNK_LIMIT);
    if (cut < SPEECH_CHUNK_LIMIT * 0.55) cut = remaining.lastIndexOf(' ', SPEECH_CHUNK_LIMIT);
    if (cut < 1) cut = SPEECH_CHUNK_LIMIT;
    chunks.push(remaining.slice(0, cut + (remaining[cut] === '.' ? 1 : 0)).trim());
    remaining = remaining.slice(cut + (remaining[cut] === '.' ? 1 : 0)).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function buildSpeechSegments(verses: BibleAudioVerse[], rate: number): SpeechSegment[] {
  let start = 0;
  return verses.flatMap(({ verse, text }) => splitSpeechText(text).map((chunk) => {
    const words = chunk.split(/\s+/).filter(Boolean).length;
    const duration = Math.max(0.8, words / (ESTIMATED_WORDS_PER_MINUTE * Math.max(rate, 0.1) / 60));
    const segment = { verse, text: chunk, start, duration };
    start += duration;
    return segment;
  }));
}

function audioPositionStorageKey(userId: string, chapterKey: string) {
  return userId && chapterKey
    ? `bf-bible-audio-position-v1:${encodeURIComponent(userId)}:${encodeURIComponent(chapterKey)}`
    : '';
}

function readSavedVerse(key: string) {
  if (!key) return null;
  try {
    const verse = Number(window.localStorage.getItem(key));
    return Number.isInteger(verse) && verse > 0 ? verse : null;
  } catch { return null; }
}

function saveVerse(key: string, verse: number) {
  if (!key) return;
  try { window.localStorage.setItem(key, String(verse)); } catch { /* Resume is best-effort when storage is unavailable. */ }
}

function clearSavedVerse(key: string) {
  if (!key) return;
  try { window.localStorage.removeItem(key); } catch { /* Resume is best-effort when storage is unavailable. */ }
}

function formatAudioTime(seconds: number) {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function BibleAudioPlayer({
  chapterKey,
  chapterTitle,
  verses,
  translation,
  progressOwnerId,
  ready,
  loadError,
  onNextChapter,
  onActivity,
  onPlaybackChange,
  onVerseChange,
  onRegisterVerseStarter,
}: {
  chapterKey: string;
  chapterTitle: string;
  verses: BibleAudioVerse[];
  translation: string;
  progressOwnerId: string;
  ready: boolean;
  loadError?: string;
  onNextChapter: () => boolean;
  onActivity: () => void;
  onPlaybackChange: (playing: boolean) => void;
  onVerseChange: (verse: number | null) => void;
  onRegisterVerseStarter: (starter: StartVerse | null) => void;
}) {
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [rate, setRate] = useState(0.9);
  const [message, setMessage] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [resumePosition, setResumePosition] = useState<{ key: string; verse: number | null; remote: boolean } | null>(null);
  const segments = useMemo(() => buildSpeechSegments(verses, rate), [verses, rate]);
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  const totalDuration = segments.length ? segments[segments.length - 1].start + segments[segments.length - 1].duration : 0;
  const positionKey = audioPositionStorageKey(progressOwnerId, chapterKey);
  const statusRef = useRef<PlaybackStatus>('idle');
  const generationRef = useRef(0);
  const currentChapterKeyRef = useRef(chapterKey);
  const waitingForNextChapterRef = useRef(false);
  const onNextChapterRef = useRef(onNextChapter);
  const onActivityRef = useRef(onActivity);
  const onPlaybackChangeRef = useRef(onPlaybackChange);
  const onVerseChangeRef = useRef(onVerseChange);
  const rateRef = useRef(rate);
  const startChapterRef = useRef<(fromBeginning?: boolean, segmentIndex?: number, offset?: number, announceTitle?: boolean) => void>(() => undefined);
  const loadedPositionKeyRef = useRef('');
  const saveQueueRef = useRef(Promise.resolve());
  const segmentIndexRef = useRef(0);
  const selectedSegmentIndexRef = useRef(0);
  const segmentOffsetRef = useRef(0);
  const segmentStartedAtRef = useRef(0);
  const segmentUtteranceActiveRef = useRef(false);
  const activeVerseRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<{ segmentIndex: number; offset: number } | null>(null);
  const lastSeekCommitRef = useRef<{ time: number; at: number } | null>(null);

  onNextChapterRef.current = onNextChapter;
  onActivityRef.current = onActivity;
  onPlaybackChangeRef.current = onPlaybackChange;
  onVerseChangeRef.current = onVerseChange;
  rateRef.current = rate;
  const persistPosition = useCallback((verse: number | null) => {
    if (verse === null) clearSavedVerse(positionKey);
    else saveVerse(positionKey, verse);
    const [bookId, chapterText] = chapterKey.split(':');
    const chapter = Number(chapterText);
    if (!bookId || !Number.isInteger(chapter) || chapter < 1) return;
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => { await saveBibleAudioPosition(bookId, chapter, verse); })
      .catch(() => setMessage('Playback works, but this listening position could not sync yet.'));
  }, [chapterKey, positionKey]);
  const selectSegment = (index: number, offset = 0) => {
    const segment = segmentsRef.current[index];
    if (!segment) return;
    segmentIndexRef.current = index;
    selectedSegmentIndexRef.current = index;
    segmentOffsetRef.current = Math.max(0, Math.min(segment.duration, offset));
    segmentStartedAtRef.current = 0;
    setCurrentTime(segment.start + segmentOffsetRef.current);
    persistPosition(segment.verse);
    if (activeVerseRef.current !== segment.verse) {
      activeVerseRef.current = segment.verse;
      onVerseChangeRef.current(segment.verse);
    }
  };
  const startAtVerse = useCallback((verse: number) => {
    const index = segmentsRef.current.findIndex(segment => segment.verse === verse);
    if (index < 0) return;
    pendingSeekRef.current = null;
    startChapterRef.current(false, index, 0, false);
  }, []);

  const supported = typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const updateStatus = (next: PlaybackStatus) => {
    const wasPlaying = statusRef.current === 'playing';
    statusRef.current = next;
    setStatus(next);
    const isPlaying = next === 'playing';
    if (wasPlaying !== isPlaying) onPlaybackChangeRef.current(isPlaying);
  };

  const speakChapter = (fromBeginning = false, requestedSegment?: number, requestedOffset = 0, announceTitle = true) => {
    if (!supported || !ready || !segmentsRef.current.length) return;

    generationRef.current += 1;
    const generation = generationRef.current;
    window.speechSynthesis.cancel();
    waitingForNextChapterRef.current = false;
    setMessage('');
    updateStatus('playing');
    onActivityRef.current();
    const startIndex = requestedSegment ?? (fromBeginning ? 0 : selectedSegmentIndexRef.current);
    const startOffset = requestedSegment === undefined
      ? (fromBeginning ? 0 : segmentOffsetRef.current)
      : requestedOffset;
    segmentStartedAtRef.current = 0;
    segmentUtteranceActiveRef.current = false;
    segmentOffsetRef.current = 0;

    const speakSegment = (index: number, offset = 0) => {
      const segment = segmentsRef.current[index];
      if (!segment || generationRef.current !== generation || statusRef.current !== 'playing') return;
      selectSegment(index, offset);
      segmentStartedAtRef.current = performance.now();
      segmentUtteranceActiveRef.current = true;
      const utterance = new SpeechSynthesisUtterance(speechTextAtOffset(segment.text, offset, segment.duration));
      utterance.lang = 'en-US';
      utterance.rate = rateRef.current;
      utterance.onstart = () => {
        if (generationRef.current === generation) {
          segmentStartedAtRef.current = performance.now();
          segmentUtteranceActiveRef.current = true;
        }
      };
      utterance.onend = () => {
        if (generationRef.current !== generation || statusRef.current !== 'playing') return;
        segmentUtteranceActiveRef.current = false;
        segmentStartedAtRef.current = 0;
        const finished = segmentsRef.current[index] ?? segment;
        segmentOffsetRef.current = finished.duration;
        setCurrentTime(finished.start + finished.duration);
        if (index + 1 < segmentsRef.current.length) {
          speakSegment(index + 1);
          return;
        }

        waitingForNextChapterRef.current = true;
        persistPosition(null);
        if (!onNextChapterRef.current()) {
          waitingForNextChapterRef.current = false;
          segmentIndexRef.current = 0;
          selectedSegmentIndexRef.current = 0;
          segmentOffsetRef.current = 0;
          setCurrentTime(0);
          updateStatus('idle');
           setMessage(`You have reached the end of the ${translation}.`);
        }
      };
      utterance.onerror = () => {
        if (generationRef.current !== generation) return;
        waitingForNextChapterRef.current = false;
        segmentUtteranceActiveRef.current = false;
        segmentStartedAtRef.current = 0;
        updateStatus('idle');
        setMessage('Audio playback stopped. Try playing the chapter again.');
      };
      window.speechSynthesis.speak(utterance);
    };

    const beginAtSelectedVerse = () => speakSegment(startIndex, startOffset);
    if (announceTitle && chapterTitle.trim()) {
      const titleUtterance = new SpeechSynthesisUtterance(chapterTitle);
      titleUtterance.lang = 'en-US';
      titleUtterance.rate = rateRef.current;
      titleUtterance.onend = () => {
        if (generationRef.current === generation && statusRef.current === 'playing') beginAtSelectedVerse();
      };
      titleUtterance.onerror = () => {
        if (generationRef.current !== generation) return;
        updateStatus('idle');
        setMessage('Audio playback stopped. Try playing the chapter again.');
      };
      window.speechSynthesis.speak(titleUtterance);
    } else beginAtSelectedVerse();
  };
  startChapterRef.current = speakChapter;

  useEffect(() => {
    onRegisterVerseStarter(supported ? startAtVerse : null);
    return () => onRegisterVerseStarter(null);
  }, [onRegisterVerseStarter, startAtVerse, supported]);

  useEffect(() => {
    if (!ready || !positionKey) return;
    let active = true;
    setResumePosition(null);
    const [bookId, chapterText] = chapterKey.split(':');
    const chapter = Number(chapterText);
    if (!bookId || !Number.isInteger(chapter) || chapter < 1) return () => { active = false; };
    void bibleAudioPosition(bookId, chapter)
      .then(position => {
        if (active) setResumePosition({ key: positionKey, verse: position.verse, remote: true });
      })
      .catch(() => {
        if (active) setResumePosition({ key: positionKey, verse: readSavedVerse(positionKey), remote: false });
      });
    return () => { active = false; };
  }, [chapterKey, positionKey, ready]);

  useEffect(() => {
    if (!ready || !segments.length || !positionKey || resumePosition?.key !== positionKey || loadedPositionKeyRef.current === positionKey) return;
    loadedPositionKeyRef.current = positionKey;
    const savedVerse = resumePosition.verse;
    if (resumePosition.remote && savedVerse === null) clearSavedVerse(positionKey);
    const savedSegment = savedVerse === null ? -1 : segments.findIndex((segment) => segment.verse === savedVerse);
    if (savedSegment >= 0) selectSegment(savedSegment);
    else {
      if (savedVerse !== null) persistPosition(null);
      segmentIndexRef.current = 0;
      selectedSegmentIndexRef.current = 0;
      segmentOffsetRef.current = 0;
      setCurrentTime(0);
    }
  }, [positionKey, ready, resumePosition, segments, persistPosition]);

  useEffect(() => {
    if (chapterKey === currentChapterKeyRef.current) return;
    currentChapterKeyRef.current = chapterKey;
    setCurrentTime(0);
    setScrubTime(null);
    segmentIndexRef.current = 0;
    selectedSegmentIndexRef.current = 0;
    segmentOffsetRef.current = 0;
    segmentStartedAtRef.current = 0;
    segmentUtteranceActiveRef.current = false;
    pendingSeekRef.current = null;
    activeVerseRef.current = null;
    onVerseChangeRef.current(null);
    if (waitingForNextChapterRef.current) {
      loadedPositionKeyRef.current = positionKey;
      return;
    }

    generationRef.current += 1;
    window.speechSynthesis?.cancel();
    updateStatus('idle');
    setMessage('');
  }, [chapterKey, positionKey]);

  useEffect(() => {
    if (!waitingForNextChapterRef.current || statusRef.current !== 'playing' || !ready) return;
    waitingForNextChapterRef.current = false;
    startChapterRef.current(true, 0, 0);
  }, [chapterKey, ready, segments]);

  useEffect(() => {
    if (status !== 'playing') return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') onActivityRef.current();
    }, 45_000);
    return () => window.clearInterval(interval);
  }, [status]);

  useEffect(() => {
    if (status !== 'playing') return;
    const interval = window.setInterval(() => {
      if (waitingForNextChapterRef.current) return;
      const segment = segmentsRef.current[segmentIndexRef.current];
      if (!segment || !segmentUtteranceActiveRef.current || !segmentStartedAtRef.current) return;
      const elapsed = segmentOffsetRef.current + (performance.now() - segmentStartedAtRef.current) / 1000;
      setCurrentTime(segment.start + Math.min(segment.duration, elapsed));
    }, 250);
    return () => window.clearInterval(interval);
  }, [status]);

  useEffect(() => () => {
    generationRef.current += 1;
    window.speechSynthesis?.cancel();
    segmentUtteranceActiveRef.current = false;
    // Full-screen transitions can remount the toolbar; do not leave the timer marked as listening.
    onPlaybackChangeRef.current(false);
    onVerseChangeRef.current(null);
  }, []);

  const togglePlayback = () => {
    if (statusRef.current === 'playing') {
      const segment = segmentsRef.current[segmentIndexRef.current];
      if (segment && segmentUtteranceActiveRef.current && segmentStartedAtRef.current) {
        segmentOffsetRef.current = Math.max(0, Math.min(segment.duration, segmentOffsetRef.current + (performance.now() - segmentStartedAtRef.current) / 1000));
        segmentStartedAtRef.current = 0;
        segmentUtteranceActiveRef.current = false;
        setCurrentTime(segment.start + segmentOffsetRef.current);
        persistPosition(segment.verse);
      }
      window.speechSynthesis.pause();
      updateStatus('paused');
      return;
    }
    if (statusRef.current === 'paused') {
      onActivityRef.current();
      if (pendingSeekRef.current) {
        const pending = pendingSeekRef.current;
        pendingSeekRef.current = null;
        speakChapter(false, pending.segmentIndex, pending.offset, false);
        return;
      }
      if (waitingForNextChapterRef.current) {
        if (ready) {
          waitingForNextChapterRef.current = false;
          startChapterRef.current(true, 0, 0);
        }
      } else {
        if (segmentUtteranceActiveRef.current) segmentStartedAtRef.current = performance.now();
        updateStatus('playing');
        window.speechSynthesis.resume();
      }
      return;
    }
    startChapterRef.current();
  };

  const stopPlayback = () => {
    const segment = segmentsRef.current[segmentIndexRef.current];
    if (segment) {
      selectedSegmentIndexRef.current = segmentIndexRef.current;
      segmentOffsetRef.current = 0;
      setCurrentTime(segment.start);
      persistPosition(segment.verse);
    }
    generationRef.current += 1;
    waitingForNextChapterRef.current = false;
    segmentStartedAtRef.current = 0;
    segmentUtteranceActiveRef.current = false;
    pendingSeekRef.current = null;
    window.speechSynthesis?.cancel();
    updateStatus('idle');
    setMessage('');
  };

  const seekTo = (requestedTime: number) => {
    const currentSegments = segmentsRef.current;
    if (!currentSegments.length) return;
    const plan = planAudioSeek(currentSegments, requestedTime, statusRef.current);
    if (!plan) return;
    const target = currentSegments[plan.index];
    setScrubTime(null);
    selectSegment(plan.index, plan.offset);
    if (plan.action === 'restart') {
      speakChapter(false, plan.index, plan.offset, false);
    } else if (plan.action === 'resume') {
      generationRef.current += 1;
      window.speechSynthesis?.cancel();
      pendingSeekRef.current = { segmentIndex: plan.index, offset: plan.offset };
    }
    setCurrentTime(plan.position);
  };

  const commitScrub = (value?: number) => {
    const next = value ?? scrubTime;
    if (next === null || next === undefined) return;
    const lastCommit = lastSeekCommitRef.current;
    const now = performance.now();
    if (lastCommit && Math.abs(lastCommit.time - next) < 0.05 && now - lastCommit.at < 150) return;
    lastSeekCommitRef.current = { time: next, at: now };
    seekTo(next);
  };

  const displayedTime = Math.max(0, Math.min(totalDuration, scrubTime ?? currentTime));
  const progressVerse = segments.length
    ? segments.find((segment) => displayedTime < segment.start + segment.duration)?.verse ?? segments[segments.length - 1].verse
    : null;

  return <div className="bible-audio-player" role="group" aria-label={`${translation} audio player`}>
    {!supported ? <span className="bible-audio-unavailable">Audio reading is not supported by this browser.</span> : <>
      <button type="button" className="bible-audio-control primary" onClick={togglePlayback}
        disabled={!ready} aria-label={status === 'playing' ? 'Pause Bible audio' : status === 'paused' ? 'Resume Bible audio' : 'Play Bible audio'}
        data-testid="button-bible-audio-toggle">
        {status === 'playing' ? <Pause size={15} /> : status === 'paused' ? <Play size={15} /> : <Headphones size={15} />}
        {status === 'playing' ? 'Pause' : status === 'paused' ? 'Resume' : 'Listen'}
      </button>
      {status !== 'idle' && <button type="button" className="bible-audio-control" onClick={stopPlayback}
        aria-label="Stop Bible audio" data-testid="button-bible-audio-stop"><Square size={14} />Stop</button>}
      <label className="bible-audio-speed">
        <span>Speed</span>
        <select value={rate} onChange={(event) => setRate(Number(event.target.value))} aria-label="Bible audio speed"
          data-testid="select-bible-audio-speed">
          <option value={0.8}>0.8×</option>
          <option value={0.9}>0.9×</option>
          <option value={1}>1×</option>
          <option value={1.2}>1.2×</option>
          <option value={1.4}>1.4×</option>
        </select>
      </label>
      <div className="bible-audio-seek">
        <div className="bible-audio-seek-label">
          <span>{progressVerse ? `Verse ${progressVerse} · seek by verse` : 'Seek by verse'}</span>
          <span>{formatAudioTime(displayedTime)} / {formatAudioTime(totalDuration)} · approx.</span>
        </div>
        <input type="range" min={0} max={Math.max(totalDuration, 0.1)} step={0.1} value={displayedTime}
          onChange={(event) => setScrubTime(Number(event.target.value))}
          onPointerUp={(event) => commitScrub(Number(event.currentTarget.value))}
          onTouchEnd={(event) => commitScrub(Number(event.currentTarget.value))}
          onKeyUp={(event) => commitScrub(Number(event.currentTarget.value))}
          onBlur={() => commitScrub()}
          disabled={!ready || !segments.length}
          aria-label="Seek within chapter audio"
          aria-valuetext={`${formatAudioTime(displayedTime)} of approximately ${formatAudioTime(totalDuration)}${progressVerse ? `, verse ${progressVerse}` : ''}`}
          data-testid="range-bible-audio-position" />
      </div>
    </>}
    <span className="bible-audio-status" role="status" aria-live="polite">
      {message || (status === 'playing'
        ? ready ? 'Counts as reading time while this reader is open · auto-continues'
          : loadError ? 'Chapter could not load. Retry to continue audio.' : 'Loading the next chapter…'
        : status === 'paused' ? 'Audio paused' : loadError ? 'Retry the chapter to continue audio' : `Device voice · ${translation}`)}
    </span>
  </div>;
}
