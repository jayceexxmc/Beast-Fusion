export type SpeechSegment = { verse: number; text: string; start: number; duration: number };
export type AudioSeekStatus = 'idle' | 'playing' | 'paused';
export type AudioSeekPlan = {
  index: number;
  offset: number;
  position: number;
  action: 'select' | 'restart' | 'resume';
};

export function planAudioSeek(
  segments: SpeechSegment[],
  requestedTime: number,
  status: AudioSeekStatus,
): AudioSeekPlan | null {
  if (!segments.length) return null;
  const last = segments[segments.length - 1];
  const totalDuration = last.start + last.duration;
  const position = Math.max(0, Math.min(totalDuration, Number.isFinite(requestedTime) ? requestedTime : 0));
  const targetIndex = segments.findIndex(segment => position < segment.start + segment.duration);
  const index = targetIndex < 0 ? segments.length - 1 : targetIndex;
  const segment = segments[index];
  return {
    index,
    offset: Math.max(0, Math.min(segment.duration, position - segment.start)),
    position,
    action: status === 'playing' ? 'restart' : status === 'paused' ? 'resume' : 'select',
  };
}

/**
 * Browser speech synthesis cannot resume halfway through an utterance.
 * Start at the nearest estimated word boundary while keeping the requested
 * timeline position for the progress UI.
 */
export function speechTextAtOffset(text: string, offset: number, duration: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || duration <= 0 || offset <= 0) return text;
  const estimatedSecondsPerWord = duration / words.length;
  const wordsToSkip = Math.min(
    words.length - 1,
    Math.floor(Math.max(0, offset) / estimatedSecondsPerWord),
  );
  return words.slice(wordsToSkip).join(' ');
}
