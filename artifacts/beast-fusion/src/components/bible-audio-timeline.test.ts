import assert from 'node:assert/strict';
import test from 'node:test';
import { planAudioSeek, speechTextAtOffset, type SpeechSegment } from './bible-audio-timeline';

const segments: SpeechSegment[] = [
  { verse: 1, text: 'First verse text.', start: 0, duration: 4 },
  { verse: 1, text: 'First verse continues.', start: 4, duration: 3 },
  { verse: 2, text: 'Second verse text.', start: 7, duration: 5 },
];

test('seeking keeps the selected time inside a segment and chooses the matching verse', () => {
  assert.deepEqual(planAudioSeek(segments, 2.5, 'idle'), {
    index: 0, offset: 2.5, position: 2.5, action: 'select',
  });
  assert.deepEqual(planAudioSeek(segments, 8.25, 'idle'), {
    index: 2, offset: 1.25, position: 8.25, action: 'select',
  });
});

test('exact chunk and verse boundaries select the next segment', () => {
  assert.deepEqual(planAudioSeek(segments, 4, 'paused'), {
    index: 1, offset: 0, position: 4, action: 'resume',
  });
  assert.deepEqual(planAudioSeek(segments, 7, 'playing'), {
    index: 2, offset: 0, position: 7, action: 'restart',
  });
});

test('seeking clamps to the chapter and records the current playback action', () => {
  assert.deepEqual(planAudioSeek(segments, -3, 'idle'), {
    index: 0, offset: 0, position: 0, action: 'select',
  });
  assert.deepEqual(planAudioSeek(segments, 99, 'playing'), {
    index: 2, offset: 5, position: 12, action: 'restart',
  });
  assert.equal(planAudioSeek([], 1, 'paused'), null);
});

test('speech resumes at the estimated word for the selected timestamp', () => {
  assert.equal(speechTextAtOffset('one two three four', 2, 4), 'three four');
  assert.equal(speechTextAtOffset('one two three four', 3.9, 4), 'four');
  assert.equal(speechTextAtOffset('one two', 0, 4), 'one two');
});
