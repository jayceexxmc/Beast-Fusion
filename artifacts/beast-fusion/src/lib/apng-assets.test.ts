import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import test from 'node:test';
import { prepareApng } from './apng-assets';

const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type: string, data: Uint8Array) {
  const result = new Uint8Array(data.length + 12);
  const view = new DataView(result.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) result[4 + i] = type.charCodeAt(i);
  result.set(data, 8);
  return result;
}

function frameControl(sequence: number, numerator: number, denominator: number) {
  const data = new Uint8Array(26);
  const view = new DataView(data.buffer);
  view.setUint32(0, sequence, false);
  view.setUint32(4, 1, false);
  view.setUint32(8, 1, false);
  view.setUint16(20, numerator, false);
  view.setUint16(22, denominator, false);
  return chunk('fcTL', data);
}

function makeApng(delays: Array<[number, number]>, plays = 0) {
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, 1, false);
  new DataView(header.buffer).setUint32(4, 1, false);
  const control = new Uint8Array(8);
  const controlView = new DataView(control.buffer);
  controlView.setUint32(0, delays.length, false);
  controlView.setUint32(4, plays, false);
  const parts = [
    signature,
    chunk('IHDR', header),
    chunk('acTL', control),
    frameControl(0, ...delays[0]),
    chunk('IDAT', new Uint8Array([0])),
  ];
  for (let i = 1; i < delays.length; i++) {
    parts.push(frameControl(i, ...delays[i]));
    const frameData = new Uint8Array(5);
    new DataView(frameData.buffer).setUint32(0, i + delays.length, false);
    parts.push(chunk('fdAT', frameData));
  }
  parts.push(chunk('IEND', new Uint8Array()));
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function findChunk(bytes: Uint8Array, type: string) {
  let offset = signature.length;
  while (offset + 12 <= bytes.length) {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false);
    const chunkType = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (chunkType === type) return { data: offset + 8, length: size, crc: offset + 8 + size };
    offset += size + 12;
  }
  return null;
}

function crc32(bytes: Uint8Array, start: number, end: number) {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test('validates APNG, replaces infinite looping with one play, and reports duration', async () => {
  const input = new File([makeApng([[1, 2], [1, 2]])], 'sparkles.png', { type: 'image/png' });
  const prepared = await prepareApng(input);
  assert.equal(prepared.durationMs, 1000);
  assert.equal(prepared.frames, 2);
  assert.equal(prepared.file.name, 'sparkles.apng');
  assert.equal(prepared.file.type, 'image/apng');

  const bytes = new Uint8Array(await prepared.file.arrayBuffer());
  const animation = findChunk(bytes, 'acTL');
  assert.ok(animation);
  assert.equal(new DataView(bytes.buffer).getUint32(animation.data + 4, false), 1);
  assert.equal(
    new DataView(bytes.buffer).getUint32(animation.crc, false),
    crc32(bytes, animation.data - 4, animation.crc),
  );
  assert.equal(prepared.file.size, input.size);
});

test('rejects still PNG files and animations outside the supported playback duration', async () => {
  const still = new File([signature], 'still.png');
  await assert.rejects(prepareApng(still), /animated PNG/);

  const tooLong = new File([makeApng([[9, 1], [9, 1]])], 'long.apng');
  await assert.rejects(prepareApng(tooLong), /0.3 to 8 seconds/);
});
