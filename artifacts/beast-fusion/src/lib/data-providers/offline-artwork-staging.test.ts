import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createSupabaseArtworkDownloader,
  removeStagedOfflineAccountArtwork,
  stageOfflineAccountArtwork,
  type OfflineArtworkFileStore,
} from './offline-artwork-staging';

function pngBlob(label = 'png') {
  return new Blob([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    new TextEncoder().encode(label),
  ], { type: 'image/png' });
}

function webpBlob(label = 'webp') {
  return new Blob([
    new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
    new TextEncoder().encode(label),
  ], { type: 'image/webp' });
}

function gifBlob(label = 'gif') {
  return new Blob([
    new TextEncoder().encode('GIF89a'),
    new TextEncoder().encode(label),
  ], { type: 'image/gif' });
}

function createFileStore(options: { corruptRead?: boolean } = {}) {
  const files = new Map<string, Blob>();
  const writes: string[] = [];
  const removals: string[] = [];
  const fileStore: OfflineArtworkFileStore = {
    async write(path, base64) {
      writes.push(path);
      const binary = atob(base64);
      files.set(path, new Blob([Uint8Array.from(binary, (character) => character.charCodeAt(0))]));
    },
    async read(path, mimeType) {
      const blob = files.get(path);
      if (!blob) throw new Error('Missing test asset');
      if (options.corruptRead) return new Blob(['corrupt'], { type: mimeType });
      return new Blob([await blob.arrayBuffer()], { type: mimeType });
    },
    async remove(path) {
      removals.push(path);
      files.delete(path);
    },
  };
  return { fileStore, files, writes, removals };
}

test('static account artwork is converted to WebP and verified after local write', async () => {
  const { fileStore, files, writes } = createFileStore();
  let optimizeCalls = 0;
  const result = await stageOfflineAccountArtwork(
    ['cards/animal.png'],
    {
      download: async () => pngBlob(),
      fileStore,
      optimize: async () => {
        optimizeCalls += 1;
        return { blob: webpBlob('small'), optimized: true };
      },
    },
    { namespace: 'transfer-12345678' },
  );

  assert.equal(optimizeCalls, 1);
  assert.equal(writes.length, 1);
  assert.equal(result.manifest[0]?.format, 'webp');
  assert.equal(result.manifest[0]?.optimized, true);
  assert.equal(result.manifest[0]?.mimeType, 'image/webp');
  assert.ok(files.has(result.manifest[0]!.localPath));
  assert.equal(result.localPathBySourcePath['cards/animal.png'], result.manifest[0]?.localPath);
});

test('animated GIFs are preserved without passing through still-image conversion', async () => {
  const { fileStore } = createFileStore();
  let optimizeCalls = 0;
  const result = await stageOfflineAccountArtwork(
    ['discovery:variants/beast.gif'],
    {
      download: async () => gifBlob(),
      fileStore,
      optimize: async () => {
        optimizeCalls += 1;
        return { blob: webpBlob(), optimized: true };
      },
    },
    { namespace: 'transfer-12345678' },
  );

  assert.equal(optimizeCalls, 0);
  assert.equal(result.manifest[0]?.format, 'gif');
  assert.equal(result.manifest[0]?.optimized, false);
});

test('animated PNG artwork is preserved rather than flattened to one WebP frame', async () => {
  const { fileStore } = createFileStore();
  let optimizeCalls = 0;
  const animatedPng = new Blob([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    new TextEncoder().encode('IHDRacTL'),
  ], { type: 'image/png' });
  const result = await stageOfflineAccountArtwork(
    ['effects/animated.png'],
    {
      download: async () => animatedPng,
      fileStore,
      optimize: async () => {
        optimizeCalls += 1;
        return { blob: webpBlob(), optimized: true };
      },
    },
    { namespace: 'transfer-12345678' },
  );

  assert.equal(optimizeCalls, 0);
  assert.equal(result.manifest[0]?.format, 'png');
  assert.equal(result.manifest[0]?.optimized, false);
});

test('duplicate artwork bytes share one local file while retaining each source mapping', async () => {
  const { fileStore, writes } = createFileStore();
  const result = await stageOfflineAccountArtwork(
    ['card-a.png', 'card-b.png'],
    {
      download: async () => pngBlob('same'),
      fileStore,
      optimize: async () => ({ blob: webpBlob('shared'), optimized: true }),
    },
    { namespace: 'transfer-12345678' },
  );

  assert.equal(writes.length, 1);
  assert.equal(result.manifest.length, 2);
  assert.equal(result.localPathBySourcePath['card-a.png'], result.localPathBySourcePath['card-b.png']);
});

test('failed account imports can remove deduplicated staged artwork', async () => {
  const { fileStore, removals } = createFileStore();
  const result = await stageOfflineAccountArtwork(
    ['card-a.png', 'card-b.png'],
    {
      download: async () => pngBlob('same'),
      fileStore,
      optimize: async () => ({ blob: webpBlob('shared'), optimized: true }),
    },
    { namespace: 'transfer-12345678' },
  );
  await removeStagedOfflineAccountArtwork(result, fileStore);

  assert.equal(removals.length, 1);
  assert.deepEqual(removals, [result.manifest[0]?.localPath]);
});

test('failed local verification removes the incomplete staged file', async () => {
  const { fileStore, writes, removals } = createFileStore({ corruptRead: true });
  await assert.rejects(
    stageOfflineAccountArtwork(
      ['card-a.png'],
      {
        download: async () => pngBlob(),
        fileStore,
        optimize: async () => ({ blob: webpBlob(), optimized: true }),
      },
      { namespace: 'transfer-12345678' },
    ),
    /did not pass local storage verification/i,
  );
  assert.deepEqual(removals, writes);
});

test('remote URLs are rejected rather than fetched outside the approved Supabase buckets', async () => {
  await assert.rejects(
    stageOfflineAccountArtwork(['https://example.test/image.png'], {
      download: async () => pngBlob(),
      fileStore: createFileStore().fileStore,
    }),
    /invalid storage path/i,
  );
});

test('Supabase artwork reads map the source prefixes to their expected buckets', async () => {
  const requests: Array<{ bucket: string; path: string }> = [];
  const client = {
    storage: {
      from(bucket: string) {
        return {
          download: async (path: string) => {
            requests.push({ bucket, path });
            return { data: pngBlob(), error: null };
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  const download = createSupabaseArtworkDownloader(client);
  await download('shared:catalog/animal.png');
  await download('discovery:player/variant.gif');
  await download('player/card.png');

  assert.deepEqual(requests, [
    { bucket: 'catalog-art', path: 'catalog/animal.png' },
    { bucket: 'discovery-art', path: 'player/variant.gif' },
    { bucket: 'card-art', path: 'player/card.png' },
  ]);
});
