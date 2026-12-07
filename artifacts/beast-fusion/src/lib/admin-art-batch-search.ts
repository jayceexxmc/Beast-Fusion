import type { ArtSourceProvider, CommonsAttribution } from './admin-db';

export type ArtImportCandidate = Omit<CommonsAttribution, 'imported_at' | 'source_provider'> & {
  source_provider: ArtSourceProvider;
  preview_url: string;
  download_url: string;
  attribution_required: boolean;
};

type BatchSearches = {
  commons: () => Promise<ArtImportCandidate[]>;
  inaturalist: () => Promise<ArtImportCandidate[]>;
  pixabay: (page: number) => Promise<{
    candidates: ArtImportCandidate[];
    page: number;
    page_count: number;
    total_hits: number;
  }>;
};

export async function searchBatchArtSources(provider: ArtSourceProvider, page: number, searches: BatchSearches) {
  if (provider === 'pixabay') {
    const result = await searches.pixabay(page);
    return {
      candidates: result.candidates.slice(0, 10),
      page: result.page,
      pageCount: result.page_count,
      total: result.total_hits,
      noEligibleArt: result.candidates.length === 0,
      error: '',
      sourceWarning: '',
    };
  }
  const results = await Promise.allSettled([searches.commons(), searches.inaturalist()]);
  const candidates: ArtImportCandidate[] = [];
  const errors: string[] = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') candidates.push(...result.value.slice(0, 3));
    else errors.push(`${index === 0 ? 'Wikimedia Commons' : 'iNaturalist'}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
  });
  const unique = [...new Map(candidates.map(candidate => [candidate.source_image_url, candidate])).values()];
  return {
    candidates: unique.slice(0, 6),
    page: 1,
    pageCount: 1,
    total: unique.length,
    noEligibleArt: unique.length === 0 && errors.length === 0,
    error: unique.length === 0 ? errors.join(' ') : '',
    sourceWarning: unique.length > 0 ? errors.join(' ') : '',
  };
}
