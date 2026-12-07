import assert from 'node:assert/strict';
import test from 'node:test';
import { searchBatchArtSources, type ArtImportCandidate } from './admin-art-batch-search';

function candidate(id: number, provider: ArtImportCandidate['source_provider'] = 'pixabay'): ArtImportCandidate {
  return {
    source_provider: provider,
    file_title: `Photo ${id}`,
    artist: 'Test photographer',
    license_name: 'Pixabay Content License',
    license_url: 'https://pixabay.com/service/terms/',
    source_page_url: `https://pixabay.com/photos/animal-${id}/`,
    source_image_url: `https://pixabay.com/get/${id}.jpg`,
    preview_url: `https://cdn.pixabay.com/photo/${id}.jpg`,
    download_url: `https://pixabay.com/get/${id}.jpg`,
    attribution_required: false,
  };
}

test('Pixabay batch review calls the selected source once and keeps its page metadata', async () => {
  const requested: number[] = [];
  const result = await searchBatchArtSources('pixabay', 3, {
    commons: async () => { throw new Error('Unexpected Commons request'); },
    inaturalist: async () => { throw new Error('Unexpected iNaturalist request'); },
    pixabay: async page => {
      requested.push(page);
      return { candidates: Array.from({ length: 10 }, (_, index) => candidate(index)), page, page_count: 50, total_hits: 500 };
    },
  });
  assert.deepEqual(requested, [3]);
  assert.equal(result.page, 3);
  assert.equal(result.pageCount, 50);
  assert.equal(result.candidates.length, 10);
  assert.ok(result.candidates.every(item => item.source_provider === 'pixabay'));
  assert.equal(result.noEligibleArt, false);
});

test('Pixabay pages cannot display more than ten candidates', async () => {
  const result = await searchBatchArtSources('pixabay', 1, {
    commons: async () => [],
    inaturalist: async () => [],
    pixabay: async () => ({ candidates: Array.from({ length: 15 }, (_, index) => candidate(index)), page: 1, page_count: 2, total_hits: 15 }),
  });
  assert.equal(result.candidates.length, 10);
});

test('Pixabay failures are not silently replaced with unrelated providers', async () => {
  await assert.rejects(searchBatchArtSources('pixabay', 1, {
    commons: async () => [],
    inaturalist: async () => [],
    pixabay: async () => { throw new Error('Pixabay search limit reached'); },
  }), /Pixabay search limit reached/);
});

test('Existing dual-source batches preserve available results and warnings', async () => {
  const result = await searchBatchArtSources('wikimedia_commons', 1, {
    commons: async () => [candidate(1, 'wikimedia_commons')],
    inaturalist: async () => { throw new Error('Offline'); },
    pixabay: async () => { throw new Error('Unexpected Pixabay request'); },
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.error, '');
  assert.match(result.sourceWarning, /iNaturalist: Offline/);
  assert.equal(result.noEligibleArt, false);
});
