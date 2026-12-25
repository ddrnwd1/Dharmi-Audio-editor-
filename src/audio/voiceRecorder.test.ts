import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInputLevel,
  formatRecordingError,
  mergeFloat32Chunks,
  nextVoiceTrackName,
} from './voiceRecorder';

test('nextVoiceTrackName produces unique sequential names', () => {
  assert.equal(nextVoiceTrackName([]), 'Voice Recording 1');
  assert.equal(
    nextVoiceTrackName([{ name: 'voice recording 1' }, { name: 'Lead Vocal' }]),
    'Voice Recording 2',
  );
  assert.equal(
    nextVoiceTrackName([{ name: 'Voice Recording 1' }, { name: 'Voice Recording 2' }]),
    'Voice Recording 3',
  );
});

test('mergeFloat32Chunks concatenates recorded PCM buffers cleanly', () => {
  const a = new Float32Array([0.1, -0.2]);
  const b = new Float32Array([0.3, 0.4, -0.5]);
  const empty = new Float32Array([]);
  const merged = mergeFloat32Chunks([a, empty, b]);
  assert.equal(merged.length, 5);
  assert.ok(Math.abs(merged[0] - 0.1) < 1e-6);
  assert.ok(Math.abs(merged[1] - -0.2) < 1e-6);
  assert.ok(Math.abs(merged[2] - 0.3) < 1e-6);
  assert.ok(Math.abs(merged[4] - -0.5) < 1e-6);
});

test('computeInputLevel clamps silence to 0 and loud peaks cleanly to <= 1', () => {
  assert.equal(computeInputLevel([]), 0);
  assert.equal(computeInputLevel(new Float32Array([0, 0, 0])), 0);
  const quiet = computeInputLevel(new Float32Array([0.05, -0.05, 0.05, -0.05]));
  const loud = computeInputLevel(new Float32Array([0.9, -0.9, 0.9, -0.9]));
  assert.ok(quiet > 0 && quiet < 0.5);
  assert.ok(loud <= 1 && loud > quiet);
});

test('formatRecordingError maps browser mic errors to actionable copy', () => {
  assert.match(formatRecordingError({ name: 'NotAllowedError' }), /permission/i);
  assert.match(formatRecordingError({ name: 'NotFoundError' }), /no microphone/i);
  assert.match(formatRecordingError({ name: 'NotReadableError' }), /busy/i);
  assert.match(formatRecordingError(new Error('Custom mic error')), /Custom mic error/);
});
