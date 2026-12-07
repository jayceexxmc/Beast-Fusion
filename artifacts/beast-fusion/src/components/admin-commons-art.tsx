import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ExternalLink, ImagePlus, LoaderCircle, RefreshCw, Search, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  adminApplyCommonsArt,
  adminCommonsArtCatalog,
  adminCommonsArtRandomBatch,
  adminCommonsArtRandomReplacementBatch,
  adminPixabayArtImage,
  adminPixabayArtSearch,
  adminRetireCard,
  adminRename,
  adminSetArt,
  adminUpdateAnimal,
  discardFreshUpload,
  uploadSharedArt,
  validateArt,
  type AdminCatalogEntry,
  type ArtCreditProvider,
  type ArtSourceProvider,
  type CommonsArtEntry,
  type CommonsAttribution,
} from '@/lib/admin-db';
import { cardImageUrl, type Rarity } from '@/lib/beast-db';
import { searchBatchArtSources, type ArtImportCandidate } from '@/lib/admin-art-batch-search';
import { QuickArtDialog } from '@/components/admin-quick-art';
import './admin-commons-art.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Candidate = ArtImportCandidate;
type CommonsApiPage = {
  title?: string;
  imageinfo?: {
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    mime?: string;
    thumbmime?: string;
    extmetadata?: Record<string, { value?: string } | undefined>;
  }[];
};
type CommonsApiResponse = {
  query?: { pages?: CommonsApiPage[] };
  continue?: Record<string, string | number>;
  error?: { info?: string };
};
type InatTaxon = { id: number; name: string; preferred_common_name?: string; rank?: string };
type InatPhoto = {
  id?: number;
  url?: string;
  license_code?: string | null;
  attribution?: string;
  attribution_name?: string;
};
type InatObservation = {
  id: number;
  uri?: string;
  taxon?: { id?: number; name?: string };
  photos?: InatPhoto[];
};
type InatApiResult<T> = { results?: T[]; total_results?: number; error?: string };
type PendingImport = { path: string; digest: string };
type ManualUploadTarget = { entry: CommonsArtEntry; fromBatch: boolean; replaceExisting?: boolean };
type BatchRow = {
  entry: CommonsArtEntry;
  page: number;
  pageCount: number;
  total: number;
  candidates: Candidate[];
  loading: boolean;
  error: string;
  sourceWarning: string;
  noEligibleArt: boolean;
  retireError: string;
  selectedImageUrl: string;
  imported: boolean;
  retiring: boolean;
  retired: boolean;
};
type BatchReviewItem = { entry: CommonsArtEntry; candidate: Candidate; replaceExisting?: boolean };

const PAGE_SIZE = 40;
const BATCH_SIZES = [5, 10, 20] as const;
const INAT_LICENSE_HELP = 'https://help.inaturalist.org/en/support/solutions/articles/151000169918-can-i-use-the-photos-and-sounds-that-are-posted-on-inaturalist-';

function BatchCurrentArtPreview({ path, name }: { path: string; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setUrl(null);
    setFailed(false);
    void cardImageUrl(`shared:${path}`).then((result) => {
      if (!active) return;
      if (result) setUrl(result);
      else setFailed(true);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [path]);
  return <div className="cca-batch-current-preview" data-testid={`commons-current-art-${name.replace(/[^a-z0-9]+/gi, '-')}`}>
    <strong>Current photo</strong>
    <div className="cca-batch-current-image">
      {url
        ? <img src={url} alt={`Current shared art for ${name}`} loading="lazy" onError={() => setFailed(true)} />
        : failed
          ? <span role="alert">Current photo could not be loaded.</span>
          : <span>Loading current photo…</span>}
    </div>
  </div>;
}

function plainText(value?: string) {
  if (!value) return '';
  const doc = new DOMParser().parseFromString(value, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function secureUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' && ['creativecommons.org', 'commons.wikimedia.org', 'en.wikipedia.org'].includes(url.hostname)) {
      url.protocol = 'https:';
    }
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function reuseLicense(shortName: string, licenseUrl: string): string | null {
  const label = plainText(shortName).replace(/[–—]/g, '-').trim();
  const url = secureUrl(licenseUrl);
  const combined = `${label} ${url}`.toLowerCase();
  if (/non.?commercial|by-nc|no.?derivatives|by-nd/.test(combined)) return null;
  if (/public domain|publicdomain\/mark/.test(combined)) return 'Public domain';
  if (/\bcc0\b|publicdomain\/zero/.test(combined)) return 'CC0';

  const nameMatch = label.match(/(?:CC\s*)?BY(?:\s*-\s*SA)?\s*([1-4](?:\.[0-9])?)/i);
  const urlMatch = url.match(/creativecommons\.org\/licenses\/by(-sa)?\/([1-4](?:\.[0-9])?)/i);
  const match = nameMatch ?? (urlMatch ? [urlMatch[0], urlMatch[2]] : null);
  if (!match) return null;
  const shareAlike = /by-sa/i.test(label) || Boolean(urlMatch?.[1]);
  return `CC BY${shareAlike ? '-SA' : ''} ${match[1]}`;
}

function canonicalLicenseUrl(code: string, raw: string) {
  const safe = secureUrl(raw);
  if (safe) return safe;
  if (code === 'Public domain') return 'https://commons.wikimedia.org/wiki/Commons:Licensing';
  if (code === 'CC0') return 'https://creativecommons.org/publicdomain/zero/1.0/';
  const match = code.match(/^CC BY(-SA)? ([1-4](?:\.[0-9])?)$/);
  if (!match) return '';
  return `https://creativecommons.org/licenses/by${match[1] ? '-sa' : ''}/${match[2]}/`;
}

function candidateFromPage(page: CommonsApiPage): Candidate | null {
  const info = page.imageinfo?.[0];
  if (!info?.url || !info.descriptionurl || !info.thumburl) return null;
  if (/image\/gif|image\/apng/i.test(info.mime ?? '') || /\.(?:gif|apng)(?:$|[?#])/i.test(info.url)) return null;
  const sourcePage = secureUrl(info.descriptionurl);
  const sourceImage = secureUrl(info.url);
  const previewUrl = secureUrl(info.thumburl);
  if (!sourcePage.startsWith('https://commons.wikimedia.org/wiki/File:')
    || !sourceImage.startsWith('https://upload.wikimedia.org/')
    || !previewUrl.startsWith('https://upload.wikimedia.org/')) return null;

  const metadata = info.extmetadata ?? {};
  const rawLicenseUrl = plainText(metadata.LicenseUrl?.value ?? '');
  const licenseName = reuseLicense(metadata.LicenseShortName?.value ?? '', rawLicenseUrl);
  if (!licenseName) return null;
  const licenseUrl = canonicalLicenseUrl(licenseName, rawLicenseUrl);
  if (!licenseUrl) return null;
  const artist = plainText(metadata.Artist?.value ?? metadata.Credit?.value ?? '').slice(0, 1000) || null;
  if (licenseName.startsWith('CC BY') && !artist) return null;

  return {
    source_provider: 'wikimedia_commons',
    file_title: plainText(page.title) || 'Commons image',
    artist,
    license_name: licenseName,
    license_url: licenseUrl,
    source_page_url: sourcePage,
    source_image_url: sourceImage,
    preview_url: previewUrl,
    download_url: previewUrl,
    attribution_required: plainText(metadata.AttributionRequired?.value ?? '').toLowerCase() === 'true',
  };
}

async function searchCommons(entry: CommonsArtEntry, signal?: AbortSignal, exhaustive = false, searchName = entry.name): Promise<Candidate[]> {
  const terms = [searchName, entry.scientific_name].filter(Boolean).join(' ');
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: terms,
    gsrnamespace: '6',
    gsrlimit: '20',
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: '1200',
    format: 'json',
    formatversion: '2',
    origin: '*',
    maxlag: '5',
  });
  const maxPages = exhaustive ? 20 : 1;
  for (let page = 0; page < maxPages; page += 1) {
    const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
      signal,
      credentials: 'omit',
    });
    if (!response.ok) throw new Error(`Wikimedia Commons search failed (${response.status}).`);
    const data = await response.json() as CommonsApiResponse;
    if (data.error) throw new Error(data.error.info || 'Wikimedia Commons could not complete this search.');
    const candidates = (data.query?.pages ?? []).map(candidateFromPage).filter((candidate): candidate is Candidate => Boolean(candidate));
    if (candidates.length) return candidates;
    if (!data.continue) return [];
    if (page === maxPages - 1) throw new Error('Wikimedia Commons search is incomplete; this card was not removed.');
    for (const [key, value] of Object.entries(data.continue)) params.set(key, String(value));
  }
  return [];
}

function normalizeName(value: string | null | undefined) {
  return (value ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function sizedInatPhotoUrl(raw: string, size: 'medium' | 'large') {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 'inaturalist-open-data.s3.amazonaws.com') return '';
    if (!/\/photos\/\d+\/(?:square|small|medium|large|original)\.(?:png|jpe?g|webp)$/i.test(url.pathname)) return '';
    url.pathname = url.pathname.replace(/\/(?:square|small|medium|large|original)\.([a-z0-9]+)$/i, `/${size}.$1`);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

function inatCandidate(
  observation: InatObservation,
  photo: InatPhoto,
  index: number,
  animalName: string,
): Candidate | null {
  const code = photo.license_code?.toLowerCase();
  if (!code || !['cc0', 'cc-by', 'cc-by-sa'].includes(code)) return null;
  const originalUrl = photo.url ?? '';
  const downloadUrl = sizedInatPhotoUrl(originalUrl, 'large');
  const previewUrl = sizedInatPhotoUrl(originalUrl, 'medium');
  if (!downloadUrl || !previewUrl) return null;

  const attribution = plainText(photo.attribution ?? '');
  const artist = plainText(photo.attribution_name ?? '') || attribution.match(/^\(c\)\s*([^,]+)/i)?.[1]?.trim() || null;
  const attributionRequired = code !== 'cc0';
  if (attributionRequired && !artist) return null;
  const licenseName = code === 'cc0'
    ? 'CC0'
    : code === 'cc-by'
      ? 'CC BY (see source page for version)'
      : 'CC BY-SA (see source page for version)';
  const licenseUrl = code === 'cc0'
    ? 'https://creativecommons.org/publicdomain/zero/1.0/'
    : INAT_LICENSE_HELP;
  const photoId = photo.id ? `photo ${photo.id}` : `photo ${index + 1}`;
  const fileTitle = `iNaturalist ${photoId} · ${animalName}${artist ? ` · ${artist}` : ''}`;
  const sourcePage = observation.uri || `https://www.inaturalist.org/observations/${observation.id}`;
  if (!/^https:\/\/www\.inaturalist\.org\/observations\/\d+$/.test(sourcePage)) return null;

  return {
    source_provider: 'inaturalist',
    file_title: fileTitle.slice(0, 300),
    artist: artist?.slice(0, 1000) ?? null,
    license_name: licenseName,
    license_url: licenseUrl,
    source_page_url: sourcePage,
    source_image_url: downloadUrl,
    preview_url: previewUrl,
    download_url: downloadUrl,
    attribution_required: attributionRequired,
  };
}

async function searchInaturalist(entry: CommonsArtEntry, signal?: AbortSignal, exhaustive = false, allowNoExactTaxon = false): Promise<Candidate[]> {
  const searchTerm = entry.scientific_name?.trim() || entry.name.trim();
  if (!searchTerm) return [];
  const taxaParams = new URLSearchParams({ q: searchTerm, rank: 'species', per_page: '15' });
  const taxaResponse = await fetch(`https://api.inaturalist.org/v1/taxa/autocomplete?${taxaParams}`, {
    signal,
    credentials: 'omit',
  });
  if (!taxaResponse.ok) throw new Error(`iNaturalist species search failed (${taxaResponse.status}).`);
  const taxaData = await taxaResponse.json() as InatApiResult<InatTaxon>;
  if (taxaData.error) throw new Error(taxaData.error);
  const desiredScientific = normalizeName(entry.scientific_name);
  const desiredCommon = normalizeName(entry.name);
  const taxon = (taxaData.results ?? []).find((item) => item.rank === 'species' && (
    desiredScientific
      ? normalizeName(item.name) === desiredScientific
      : normalizeName(item.preferred_common_name) === desiredCommon
  ));
  if (!taxon) {
    if (exhaustive || allowNoExactTaxon) return [];
    throw new Error(`No exact iNaturalist species match was found for “${searchTerm}”. Try Wikimedia Commons or check the catalog taxonomy.`);
  }

  const perPage = exhaustive ? 100 : 30;
  const maxPages = exhaustive ? 10 : 1;
  const observationParams = new URLSearchParams({
    taxon_id: String(taxon.id),
    photos: 'true',
    photo_license: 'cc0,cc-by,cc-by-sa',
    quality_grade: 'research',
    order: 'desc',
    order_by: 'created_at',
    per_page: String(perPage),
    page: '1',
  });
  const candidates: Candidate[] = [];
  const usedPhotos = new Set<string>();
  for (let page = 1; page <= maxPages; page += 1) {
    observationParams.set('page', String(page));
    const observationResponse = await fetch(`https://api.inaturalist.org/v1/observations?${observationParams}`, {
      signal,
      credentials: 'omit',
    });
    if (!observationResponse.ok) throw new Error(`iNaturalist photo search failed (${observationResponse.status}).`);
    const observationData = await observationResponse.json() as InatApiResult<InatObservation>;
    if (observationData.error) throw new Error(observationData.error);

    for (const observation of observationData.results ?? []) {
      if (observation.taxon?.id !== taxon.id) continue;
      for (const [index, photo] of (observation.photos ?? []).entries()) {
        const candidate = inatCandidate(observation, photo, index, entry.name);
        if (!candidate || usedPhotos.has(candidate.source_image_url)) continue;
        usedPhotos.add(candidate.source_image_url);
        candidates.push(candidate);
        if (candidates.length >= 20) return candidates;
      }
    }

    if (!exhaustive) return candidates;
    const totalResults = observationData.total_results;
    if (!Number.isFinite(totalResults)) throw new Error('iNaturalist did not confirm the full search result count; this card was not removed.');
    if (page * perPage >= Number(totalResults)) return candidates;
    if (page === maxPages) throw new Error('iNaturalist search is incomplete; this card was not removed.');
  }
  return candidates;
}

async function searchBothSourcesForAudit(entry: CommonsArtEntry, signal: AbortSignal) {
  let commonsError = '';
  try {
    const commons = await searchCommons(entry, signal, true);
    if (commons.length) return { candidates: commons, noEligibleArt: false, error: '' };
  } catch (cause) {
    if (signal.aborted) throw cause;
    commonsError = cause instanceof Error ? cause.message : String(cause);
  }

  try {
    const inat = await searchInaturalist(entry, signal, true);
    if (inat.length) return { candidates: inat, noEligibleArt: false, error: '' };
    if (!commonsError) return { candidates: [], noEligibleArt: true, error: '' };
    return { candidates: [], noEligibleArt: false, error: `Wikimedia Commons could not be fully checked (${commonsError}); iNaturalist found no eligible image.` };
  } catch (cause) {
    if (signal.aborted) throw cause;
    const inatError = cause instanceof Error ? cause.message : String(cause);
    return {
      candidates: [],
      noEligibleArt: false,
      error: commonsError
        ? `Neither source could be fully checked. Commons: ${commonsError} iNaturalist: ${inatError}`
        : `iNaturalist could not be fully checked: ${inatError}`,
    };
  }
}

async function searchSourcesForBatch(entry: CommonsArtEntry, signal: AbortSignal, provider: ArtSourceProvider, page = 1) {
  return searchBatchArtSources(provider, page, {
    commons: () => searchCommons(entry, signal, true),
    inaturalist: () => searchInaturalist(entry, signal, true, true),
    pixabay: requestedPage => adminPixabayArtSearch(entry.name, requestedPage, signal),
  });
}

function artSourceLabel(provider: ArtCreditProvider) {
  return provider === 'inaturalist'
    ? 'iNaturalist'
    : provider === 'pixabay'
      ? 'Pixabay'
      : provider === 'mote'
        ? 'Mote Animal Encyclopedia'
        : 'Wikimedia Commons';
}

function googleImagesSearchUrl(name: string, scientificName?: string | null) {
  const query = [name, scientificName].filter(Boolean).join(' ');
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query)}`;
}

export function AdminCatalogArtSourcePicker({
  entry,
  searchName,
  onChoose,
}: {
  entry: CommonsArtEntry;
  searchName?: string;
  onChoose: (file: File, attribution: Omit<CommonsAttribution, 'imported_at'>) => void;
}) {
  const [provider, setProvider] = useState<ArtSourceProvider>('wikimedia_commons');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [searching, setSearching] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const search = async (requestedPage = 1) => {
    const queryName = searchName?.trim() || entry.name;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setCandidates([]);
    setSearching(true);
    setError('');
    try {
      let found: Candidate[];
      if (provider === 'pixabay') {
        const result = await adminPixabayArtSearch(queryName, requestedPage, controller.signal);
        if (controller.signal.aborted) return;
        found = result.candidates as Candidate[];
        setPage(result.page);
        setPageCount(result.page_count);
      } else {
        found = provider === 'inaturalist'
          ? await searchInaturalist(entry, controller.signal)
          : await searchCommons(entry, controller.signal, false, queryName);
        if (controller.signal.aborted) return;
        setPage(1);
        setPageCount(1);
      }
      if (controller.signal.aborted) return;
      setCandidates(found);
      if (!found.length) setError(`No eligible ${artSourceLabel(provider)} images were found. Try another source or use Google Images to search manually.`);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (controllerRef.current === controller) setSearching(false);
    }
  };

  const selectCandidate = async (candidate: Candidate) => {
    setDownloading(candidate.source_image_url);
    setError('');
    try {
      const blob = candidate.source_provider === 'pixabay'
        ? await adminPixabayArtImage(candidate.download_url)
        : await (async () => {
          const response = await fetch(candidate.download_url, { credentials: 'omit' });
          if (!response.ok) throw new Error(`Image download failed (${response.status}).`);
          return response.blob();
        })();
      if (blob.size < 1 || blob.size > 20 * 1024 * 1024) {
        throw new Error('The selected source image is empty or too large to crop safely.');
      }
      const mime = blob.type.toLowerCase();
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
        throw new Error('Only still PNG, JPEG, or WebP source images can be cropped.');
      }
      const stem = candidate.file_title.replace(/^File:/, '').replace(/[^a-z0-9._ -]/gi, '_').trim().slice(0, 150) || 'animal-art';
      const extension = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      const file = new File([blob], `${stem}.${extension}`, { type: mime });
      onChoose(file, {
        source_provider: candidate.source_provider,
        file_title: candidate.file_title,
        artist: candidate.artist,
        license_name: candidate.license_name,
        license_url: candidate.license_url,
        source_page_url: candidate.source_page_url,
        source_image_url: candidate.source_image_url,
        replace_existing: true,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDownloading('');
    }
  };

  return <div className="cca-inline-picker" data-testid="admin-catalog-art-source-picker">
    <div className="cca-inline-tools">
      <label className="field" style={{ flex: '1 1 180px', margin: 0 }}>
        <span>Image source</span>
        <select className="input" value={provider} onChange={(event) => {
          controllerRef.current?.abort();
          setProvider(event.target.value as ArtSourceProvider);
          setCandidates([]);
          setError('');
          setPage(1);
          setPageCount(1);
        }} data-testid="select-admin-art-source">
          <option value="wikimedia_commons">Wikimedia Commons</option>
          <option value="inaturalist">iNaturalist</option>
          <option value="pixabay">Pixabay</option>
        </select>
      </label>
      <button type="button" className="btn secondary" disabled={searching || Boolean(downloading)} onClick={() => void search(1)} data-testid="button-admin-search-source-art">
        {searching ? <LoaderCircle className="cca-spin" size={14} /> : <Search size={14} />}
        {searching ? 'Checking…' : 'Find images'}
      </button>
      <a className="btn ghost" href={googleImagesSearchUrl(searchName?.trim() || entry.name, entry.scientific_name)} target="_blank" rel="noreferrer" data-testid="link-admin-google-images">
        <ExternalLink size={14} />Google Images
      </a>
    </div>
    <p className="row-sub">Review the image, source, and license. Select one to open the crop tool; it will not be saved until you save this item.</p>
    {searching && <div className="loading-shimmer" style={{ height: 90 }} />}
    {error && <div className="notice error" role="alert" data-testid="error-admin-art-source">{error}</div>}
    {!searching && candidates.length > 0 && <>
      <div className="cca-candidate-grid">
        {candidates.map((candidate, index) => <article className="cca-candidate" key={candidate.source_image_url}>
          <div className="cca-candidate-image" role="img" aria-label={`Preview of ${candidate.file_title}`}>
            <img src={candidate.preview_url} alt={candidate.file_title} loading="lazy" referrerPolicy="no-referrer" />
            <span>{artSourceLabel(candidate.source_provider)} preview</span>
          </div>
          <div className="cca-candidate-copy">
            <strong title={candidate.file_title}>{candidate.file_title.replace(/^File:/, '')}</strong>
            <span><b>License:</b> {candidate.license_name}</span>
            <span><b>Credit:</b> {candidate.artist || 'No author listed'}</span>
            {candidate.attribution_required && <span className="cca-credit-required">Attribution required</span>}
            <a href={candidate.source_page_url} target="_blank" rel="noreferrer">Inspect source page <ExternalLink size={11} /></a>
            <button type="button" className="btn secondary" disabled={Boolean(downloading)} onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void selectCandidate(candidate);
            }} data-testid={`button-admin-use-source-art-${index}`}>
              {downloading === candidate.source_image_url ? <LoaderCircle className="cca-spin" size={14} /> : <Check size={14} />}
              {downloading === candidate.source_image_url ? 'Preparing…' : 'Use and crop'}
            </button>
          </div>
        </article>)}
      </div>
      {provider === 'pixabay' && pageCount > 1 && <div className="cca-pagination">
        <button className="btn secondary" type="button" disabled={searching || Boolean(downloading) || page <= 1} onClick={() => void search(page - 1)}><ArrowLeft size={14} />Previous</button>
        <span className="row-sub">Page {page} of {pageCount}</span>
        <button className="btn secondary" type="button" disabled={searching || Boolean(downloading) || page >= pageCount} onClick={() => void search(page + 1)}>Next<ArrowRight size={14} /></button>
      </div>}
    </>}
    {!searching && !error && candidates.length === 0 && <div className="cca-inline-empty">Choose a source and check for eligible images for {searchName?.trim() || entry.name}.</div>}
  </div>;
}

async function digestFile(file: File) {
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

function entryAsCatalogItem(entry: CommonsArtEntry): AdminCatalogEntry {
  return {
    id: entry.id,
    identity: entry.identity,
    name: entry.name,
    element: entry.element,
    secondary_element: null,
    power: entry.power,
    rarity: entry.rarity,
    complex_ability_id: entry.complex_ability_id,
    exclusive: entry.exclusive,
    art_seed: null,
    shared_image_path: entry.shared_image_path,
    category: 'Animal',
    species: entry.species,
    scientific_name: entry.scientific_name,
  };
}

type PageScrollPosition = { left: number; top: number };

function capturePageScrollPosition(): PageScrollPosition {
  return { left: window.scrollX, top: window.scrollY };
}

function restorePageScrollPosition(position: PageScrollPosition) {
  const restore = () => window.scrollTo({ ...position, behavior: 'instant' });
  requestAnimationFrame(() => {
    restore();
    requestAnimationFrame(restore);
  });
}

export function AdminCommonsArtImporter({ notify, onChanged }: { notify: Notify; onChanged: () => void }) {
  const [entries, setEntries] = useState<CommonsArtEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [queryDraft, setQueryDraft] = useState('');
  const [query, setQuery] = useState('');
  const [missingOnly, setMissingOnly] = useState(true);
  const [sourceProvider, setSourceProvider] = useState<ArtSourceProvider>('wikimedia_commons');
  const [selectedIdentity, setSelectedIdentity] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidatePage, setCandidatePage] = useState(1);
  const [candidatePageCount, setCandidatePageCount] = useState(1);
  const [pixabayTotal, setPixabayTotal] = useState(0);
  const [pixabayTotalHits, setPixabayTotalHits] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searchingBothSources, setSearchingBothSources] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [commonsError, setCommonsError] = useState('');
  const [review, setReview] = useState<{ entry: CommonsArtEntry; candidate?: Candidate; file: File; token: string; uploaded?: boolean; replaceExisting?: boolean } | null>(null);
  const [singleReviewOpen, setSingleReviewOpen] = useState(false);
  const [singleReviewEntry, setSingleReviewEntry] = useState<CommonsArtEntry | null>(null);
  const [singleReviewLoading, setSingleReviewLoading] = useState(false);
  const [singleReviewError, setSingleReviewError] = useState('');
  const [singleReviewOutcome, setSingleReviewOutcome] = useState<'saved' | 'removed' | ''>('');
  const [singleReviewDeleteConfirm, setSingleReviewDeleteConfirm] = useState(false);
  const [singleReviewRetiring, setSingleReviewRetiring] = useState(false);
  const [singleReviewImageUrl, setSingleReviewImageUrl] = useState<string | null>(null);
  const singleReviewExcludedIdentities = useRef(new Set<string>());
  const batchMode = true;
  const [batchImageMode, setBatchImageMode] = useState<'missing' | 'replace'>('missing');
  const [batchSize, setBatchSize] = useState<number>(20);
  const [batchOrder, setBatchOrder] = useState<'alphabetical' | 'random'>('random');
  const [batchRows, setBatchRows] = useState<BatchRow[]>([]);
  const [batchSearching, setBatchSearching] = useState(false);
  const [skippedBatchCount, setSkippedBatchCount] = useState(0);
  const [batchReviewQueue, setBatchReviewQueue] = useState<BatchReviewItem[]>([]);
  const [batchReviewIndex, setBatchReviewIndex] = useState(-1);
  const [renameIdentity, setRenameIdentity] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [renameSource, setRenameSource] = useState<'batch' | 'selected' | ''>('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [noEligibleArtIdentity, setNoEligibleArtIdentity] = useState('');
  const [retiringIdentity, setRetiringIdentity] = useState('');
  const [pasteTargetIdentity, setPasteTargetIdentity] = useState('');
  const [clipboardPasteIdentity, setClipboardPasteIdentity] = useState('');
  const loadGeneration = useRef(0);
  const searchController = useRef<AbortController | null>(null);
  const batchController = useRef<AbortController | null>(null);
  const batchRunGeneration = useRef(0);
  const skippedBatchIdentities = useRef(new Set<string>());
  const processedBatchIdentities = useRef(new Set<string>());
  const batchReviewQueueRef = useRef<BatchReviewItem[]>([]);
  const batchReviewIndexRef = useRef(-1);
  const pendingImports = useRef(new Map<string, PendingImport>());
  const manualUploadInput = useRef<HTMLInputElement>(null);
  const manualUploadTarget = useRef<ManualUploadTarget | null>(null);
  const manualBatchIdentity = useRef('');
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selected = entries.find((entry) => entry.identity === selectedIdentity) ?? null;
  const sourceLabel = artSourceLabel(sourceProvider);
  const displayedCandidates = sourceProvider === 'pixabay'
    ? candidates
    : candidates.slice((candidatePage - 1) * 10, candidatePage * 10);
  const hasUnfinishedBatchRows = batchRows.some((row) => !row.imported && !row.retired);
  const visibleBatchRows = batchRows;
  const beginRename = (entry: CommonsArtEntry, source: 'batch' | 'selected') => {
    setRenameIdentity(entry.identity);
    setRenameDraft(entry.name);
    setRenameSource(source);
  };
  const cancelRename = () => {
    setRenameIdentity('');
    setRenameDraft('');
    setRenameSource('');
  };
  const saveRename = async (entry: CommonsArtEntry) => {
    const name = renameDraft.trim();
    if (!name || renameBusy || batchSearching || batchReviewQueue.length || review || downloading) return;
    setRenameBusy(true);
    try {
      const result = await adminRename(entry.identity, name);
      if (!result.ok) throw new Error('The catalog name could not be updated.');
      setEntries((current) => current.map((item) => item.identity === entry.identity ? { ...item, name } : item));
      setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity
        ? { ...row, entry: { ...row.entry, name } }
        : row));
      cancelRename();
      notify(`Renamed ${entry.name} to ${name}.`, 'success');
      onChanged();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'error');
    } finally {
      setRenameBusy(false);
    }
  };

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    setError('');
    try {
      const result = await adminCommonsArtCatalog(query, page, missingOnly);
      if (generation !== loadGeneration.current) return;
      setEntries(result.entries ?? []);
      setTotal(result.total ?? 0);
      setSelectedIdentity((current) => result.entries.some((entry) => entry.identity === current) ? current : '');
      setCandidates([]);
      setCandidatePage(1);
      setCandidatePageCount(1);
      setPixabayTotal(0);
      setPixabayTotalHits(0);
      setCommonsError('');
    } catch (cause) {
      if (generation === loadGeneration.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, [missingOnly, page, query]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let current = true;
    setSingleReviewImageUrl(null);
    const path = singleReviewEntry?.shared_image_path;
    if (path) {
      void cardImageUrl(`shared:${path}`).then((url) => {
        if (current) setSingleReviewImageUrl(url);
      }).catch(() => {
        if (current) setSingleReviewImageUrl(null);
      });
    }
    return () => { current = false; };
  }, [singleReviewEntry?.identity, singleReviewEntry?.shared_image_path]);
  useEffect(() => () => {
    searchController.current?.abort();
    batchController.current?.abort();
  }, []);

  const applySearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (hasUnfinishedBatchRows || review || batchReviewQueueRef.current.length) {
      notify('Finish or skip the current batch before changing the catalog search.', 'error');
      return;
    }
    setBatchRows([]);
    setNoEligibleArtIdentity('');
    setPage(1);
    setQuery(queryDraft.trim());
  };

  const chooseSource = (provider: ArtSourceProvider) => {
    if (hasUnfinishedBatchRows || batchReviewQueueRef.current.length || review) {
      notify('Finish or skip the current batch before changing art sources.', 'error');
      return;
    }
    setSourceProvider(provider);
    setCandidates([]);
    setCandidatePage(1);
    setCandidatePageCount(1);
    setPixabayTotal(0);
    setPixabayTotalHits(0);
    setCommonsError('');
    setNoEligibleArtIdentity('');
    setBatchRows([]);
  };

  const searchSource = async (entry: CommonsArtEntry, signal?: AbortSignal, requestedPage = 1) => {
    if (sourceProvider === 'pixabay') {
      return adminPixabayArtSearch(entry.name, requestedPage, signal);
    }
    const choices = sourceProvider === 'inaturalist'
      ? await searchInaturalist(entry, signal)
      : await searchCommons(entry, signal);
    return {
      candidates: choices,
      page: 1,
      page_count: Math.max(1, Math.ceil(choices.length / 10)),
      total: choices.length,
      total_hits: choices.length,
    };
  };

  const findImages = async (entry: CommonsArtEntry, requestedPage = 1) => {
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setSelectedIdentity(entry.identity);
    if (requestedPage === 1) setCandidates([]);
    setCommonsError('');
    setNoEligibleArtIdentity('');
    setSearching(true);
    try {
      const result = await searchSource(entry, controller.signal, requestedPage);
      if (controller.signal.aborted || searchController.current !== controller) return;
      setCandidates(result.candidates as Candidate[]);
      setCandidatePage(result.page);
      setCandidatePageCount(result.page_count);
      setPixabayTotal(result.total);
      setPixabayTotalHits(result.total_hits);
      if (!result.candidates.length) {
        setCommonsError(sourceProvider === 'pixabay'
          ? `No eligible Pixabay images were found on page ${requestedPage}. Try another page, search term, or source.`
          : `No eligible ${sourceLabel} images were found. Try another search term or source.`);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setCommonsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (searchController.current === controller) setSearching(false);
    }
  };

  const auditBothSources = async (entry: CommonsArtEntry) => {
    if (searching || searchingBothSources || downloading || review || entry.shared_image_path) return;
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setSelectedIdentity(entry.identity);
    setCandidates([]);
    setCandidatePage(1);
    setCandidatePageCount(1);
    setPixabayTotal(0);
    setPixabayTotalHits(0);
    setCommonsError('');
    setNoEligibleArtIdentity('');
    setSearchingBothSources(true);
    setSearching(true);
    try {
      const result = await searchBothSourcesForAudit(entry, controller.signal);
      if (controller.signal.aborted || searchController.current !== controller) return;
      if (result.candidates.length) {
        setCandidates(result.candidates);
        notify(`Eligible art found from ${artSourceLabel(result.candidates[0].source_provider)}. Review the source and license before importing.`, 'success');
        return;
      }
      if (!result.noEligibleArt) {
        setCommonsError(result.error || 'The two sources could not be fully checked. This card was left in the catalog.');
        return;
      }

      setNoEligibleArtIdentity(entry.identity);
      setCommonsError('No eligible images were found on either source. You can upload your own art or retire this animal.');
    } catch (cause) {
      if (controller.signal.aborted) return;
      setCommonsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (searchController.current === controller) {
        setSearching(false);
        setSearchingBothSources(false);
      }
    }
  };

  const searchBatch = async () => {
    if (batchSearching || batchReviewQueueRef.current.length) return;
    batchController.current?.abort();
    const controller = new AbortController();
    batchController.current = controller;
    const generation = ++batchRunGeneration.current;
    setBatchSearching(true);
    try {
    const excludedIdentities = [...new Set([
      ...skippedBatchIdentities.current,
      ...processedBatchIdentities.current,
    ])];
    const replacementMode = batchImageMode === 'replace';
    const targets = batchOrder === 'random'
      ? (replacementMode
        ? (await adminCommonsArtRandomReplacementBatch(query, 20, excludedIdentities)).entries
        : (await adminCommonsArtRandomBatch(query, batchSize, excludedIdentities)).entries)
      : entries
      .filter((entry) => (replacementMode ? Boolean(entry.shared_image_path) : !entry.shared_image_path)
        && !skippedBatchIdentities.current.has(entry.identity)
        && !processedBatchIdentities.current.has(entry.identity))
      .slice(0, replacementMode ? 20 : batchSize);
    if (controller.signal.aborted || generation !== batchRunGeneration.current) return;
    if (!targets.length) {
      notify(replacementMode
        ? 'No matching active animals with existing art remain in this batch. Change the search or clear skipped cards.'
        : batchOrder === 'random'
          ? 'No matching unreviewed animals are missing artwork. Change the search or clear skipped cards.'
          : 'No more unskipped cards on this catalog page. Move to another page or clear skipped cards.', 'error');
      return;
    }
    setBatchRows(targets.map((entry) => ({
      entry,
      page: 1,
      pageCount: 1,
      total: 0,
      candidates: [],
      loading: true,
      error: '',
      sourceWarning: '',
      noEligibleArt: false,
      retireError: '',
      selectedImageUrl: '',
      imported: false,
      retiring: false,
      retired: false,
    })));
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < targets.length && !controller.signal.aborted) {
        const index = nextIndex++;
        const entry = targets[index];
        try {
          const result = await searchSourcesForBatch(entry, controller.signal, sourceProvider);
          if (controller.signal.aborted || generation !== batchRunGeneration.current) return;
          setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity
            ? {
              ...row,
              candidates: result.candidates,
              page: result.page,
              pageCount: result.pageCount,
              total: result.total,
              loading: false,
              error: result.error,
              sourceWarning: result.sourceWarning,
              noEligibleArt: result.noEligibleArt,
            }
            : row));
        } catch (cause) {
          if (controller.signal.aborted || generation !== batchRunGeneration.current) return;
          setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity
            ? { ...row, loading: false, error: cause instanceof Error ? cause.message : String(cause) }
            : row));
        }
      }
    };
      await Promise.all(Array.from({ length: Math.min(sourceProvider === 'pixabay' ? 1 : 2, targets.length) }, () => worker()));
    } catch (cause) {
      if (!controller.signal.aborted && generation === batchRunGeneration.current) {
        notify(cause instanceof Error ? cause.message : 'Could not load this batch. Please retry.', 'error');
      }
    } finally {
      if (generation === batchRunGeneration.current) {
        setBatchSearching(false);
        if (batchController.current === controller) batchController.current = null;
      }
    }
  };

  const loadSingleReviewAnimal = async (excludeIdentity?: string) => {
    if (excludeIdentity) singleReviewExcludedIdentities.current.add(excludeIdentity);
    setSingleReviewLoading(true);
    setSingleReviewError('');
    setSingleReviewEntry(null);
    setSingleReviewImageUrl(null);
    setSingleReviewOutcome('');
    setSingleReviewDeleteConfirm(false);
    const excluded = [...singleReviewExcludedIdentities.current];
    try {
      const primary = batchImageMode === 'replace'
        ? await adminCommonsArtRandomReplacementBatch(query, 1, excluded)
        : await adminCommonsArtRandomBatch(query, 1, excluded);
      let next = primary.entries?.[0];
      if (!next) {
        const fallback = batchImageMode === 'replace'
          ? await adminCommonsArtRandomBatch(query, 1, excluded)
          : await adminCommonsArtRandomReplacementBatch(query, 1, excluded);
        next = fallback.entries?.[0];
      }
      if (!next) throw new Error('No more active animals are available for review. You can start over to review animals again.');
      singleReviewExcludedIdentities.current.add(next.identity);
      setSingleReviewEntry(next);
    } catch (cause) {
      setSingleReviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSingleReviewLoading(false);
    }
  };

  const openSingleReview = () => {
    singleReviewExcludedIdentities.current.clear();
    setSingleReviewOpen(true);
    void loadSingleReviewAnimal();
  };

  const closeSingleReview = () => {
    if (singleReviewRetiring) return;
    setSingleReviewOpen(false);
    setSingleReviewEntry(null);
    setSingleReviewOutcome('');
    setSingleReviewDeleteConfirm(false);
  };

  const retireFromSingleReview = async () => {
    const entry = singleReviewEntry;
    if (!entry || singleReviewRetiring) return;
    setSingleReviewRetiring(true);
    setSingleReviewError('');
    try {
      await adminRetireCard(entry.identity, true);
      setSingleReviewOutcome('removed');
      setSingleReviewDeleteConfirm(false);
      notify(`${entry.name} was removed from the active Bestiary. Owned copies and history were kept.`, 'success');
      onChanged();
      void load();
    } catch (cause) {
      setSingleReviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSingleReviewRetiring(false);
    }
  };

  const retryBatchEntry = async (entry: CommonsArtEntry, requestedPage?: number) => {
    const row = batchRows.find((item) => item.entry.identity === entry.identity);
    if (!row || row.imported || row.retired || batchSearching || batchReviewQueueRef.current.length) return;
    if (requestedPage !== undefined && row.selectedImageUrl) return;
    const controller = new AbortController();
    batchController.current?.abort();
    batchController.current = controller;
    const generation = ++batchRunGeneration.current;
    setBatchSearching(true);
    setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity
      ? { ...row, page: requestedPage ?? row.page, candidates: [], loading: true, error: '', sourceWarning: '', noEligibleArt: false, retireError: '', selectedImageUrl: '' }
      : row));
    try {
      const result = await searchSourcesForBatch(entry, controller.signal, sourceProvider, requestedPage ?? row.page);
      if (controller.signal.aborted || generation !== batchRunGeneration.current) return;
      setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity
        ? {
          ...row,
          candidates: result.candidates,
          page: result.page,
          pageCount: result.pageCount,
          total: result.total,
          loading: false,
          error: result.error,
          sourceWarning: result.sourceWarning,
          noEligibleArt: result.noEligibleArt,
        }
        : row));
    } catch (cause) {
      if (controller.signal.aborted || generation !== batchRunGeneration.current) return;
      setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity
        ? { ...row, loading: false, error: cause instanceof Error ? cause.message : String(cause) }
        : row));
    } finally {
      if (generation === batchRunGeneration.current) {
        setBatchSearching(false);
        if (batchController.current === controller) batchController.current = null;
      }
    }
  };

  const clearBatchSkips = () => {
    skippedBatchIdentities.current.clear();
    setSkippedBatchCount(0);
  };

  const skipBatchEntry = (identity: string) => {
    if (processedBatchIdentities.current.has(identity)) return;
    const row = batchRows.find((item) => item.entry.identity === identity);
    if (row?.retired || row?.retiring) return;
    skippedBatchIdentities.current.add(identity);
    setSkippedBatchCount(skippedBatchIdentities.current.size);
    setBatchRows((current) => current.filter((row) => row.entry.identity !== identity));
  };

  const retireBatchEntry = async (entry: CommonsArtEntry) => {
    const row = batchRows.find((item) => item.entry.identity === entry.identity);
    if (!row || row.retiring || row.retired || row.selectedImageUrl || batchSearching || batchReviewQueueRef.current.length) return;
    const scrollPosition = capturePageScrollPosition();
    const confirmed = window.confirm(`Retire ${entry.name} from the active Bestiary? This keeps owned copies and history, but removes it from the active catalog.`);
    if (!confirmed) {
      restorePageScrollPosition(scrollPosition);
      return;
    }
    setBatchRows((current) => current.map((item) => item.entry.identity === entry.identity ? { ...item, retiring: true } : item));
    try {
      await adminRetireCard(entry.identity, true);
      processedBatchIdentities.current.add(entry.identity);
      setBatchRows((current) => current.map((item) => item.entry.identity === entry.identity
        ? { ...item, retiring: false, retired: true }
        : item));
      notify(`${entry.name} was retired from the active Bestiary. Owned copies and history were kept.`, 'success');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setBatchRows((current) => current.map((item) => item.entry.identity === entry.identity
        ? { ...item, retiring: false, retireError: message }
        : item));
      notify(message, 'error');
    } finally {
      restorePageScrollPosition(scrollPosition);
    }
  };

  const getManualUploadTarget = (entry: CommonsArtEntry, fromBatch = false): ManualUploadTarget | null => {
    const batchRow = fromBatch ? batchRows.find((row) => row.entry.identity === entry.identity) : null;
    const replaceExisting = fromBatch && batchImageMode === 'replace';
    if ((entry.shared_image_path && !replaceExisting) || review || downloading || batchSearching || batchRow?.retiring || batchRow?.retired || batchReviewQueueRef.current.length) return null;
    return { entry, fromBatch, replaceExisting };
  };

  const processManualUploadFile = (file: File, target: ManualUploadTarget) => {
    const validationError = validateArt(file);
    if (validationError) {
      manualBatchIdentity.current = '';
      notify(validationError, 'error');
      return;
    }
    setPasteTargetIdentity('');
    manualBatchIdentity.current = target.fromBatch ? target.entry.identity : '';
    setReview({ entry: target.entry, file, token: crypto.randomUUID(), uploaded: true, replaceExisting: target.replaceExisting });
  };

  const beginManualUpload = (entry: CommonsArtEntry, fromBatch = false) => {
    const target = getManualUploadTarget(entry, fromBatch);
    if (!target) return;
    manualUploadTarget.current = target;
    manualBatchIdentity.current = '';
    if (manualUploadInput.current) {
      manualUploadInput.current.value = '';
      manualUploadInput.current.click();
    }
  };

  const pasteManualUpload = async (entry: CommonsArtEntry, fromBatch = true) => {
    const target = getManualUploadTarget(entry, fromBatch);
    if (!target || clipboardPasteIdentity) return;
    setPasteTargetIdentity('');
    setClipboardPasteIdentity(entry.identity);
    try {
      if (!navigator.clipboard?.read) {
        setPasteTargetIdentity(entry.identity);
        return;
      }
      const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
      const clipboardItems = await navigator.clipboard.read();
      let file: File | null = null;
      for (const item of clipboardItems) {
        const mime = item.types.find((type) => allowedTypes.includes(type.toLowerCase()))?.toLowerCase();
        if (!mime) continue;
        const blob = await item.getType(mime);
        const extension = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
        const stem = entry.name.replace(/[^a-z0-9._ -]/gi, '_').trim().slice(0, 120) || 'animal-art';
        file = new File([blob], `${stem}.${extension}`, { type: mime });
        break;
      }
      if (file) processManualUploadFile(file, target);
      else setPasteTargetIdentity(entry.identity);
    } catch {
      setPasteTargetIdentity(entry.identity);
    } finally {
      setClipboardPasteIdentity('');
    }
  };

  const handlePastedImage = (event: React.ClipboardEvent<HTMLDivElement>, entry: CommonsArtEntry, fromBatch = true) => {
    event.preventDefault();
    const target = getManualUploadTarget(entry, fromBatch);
    if (!target) return;
    const imageItem = Array.from(event.clipboardData.items).find((item) => item.kind === 'file' && item.type.startsWith('image/'));
    const file = imageItem?.getAsFile();
    if (!file) {
      notify('No image was found in the clipboard. Copy the image itself, then paste it here.', 'error');
      return;
    }
    processManualUploadFile(file, target);
  };

  const handleManualUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0] ?? null;
    const target = manualUploadTarget.current;
    manualUploadTarget.current = null;
    input.value = '';
    if (!file || !target) {
      manualBatchIdentity.current = '';
      return;
    }
    processManualUploadFile(file, target);
  };

  const retireSingleNoArt = async (entry: CommonsArtEntry) => {
    if (noEligibleArtIdentity !== entry.identity || retiringIdentity) return;
    const scrollPosition = capturePageScrollPosition();
    const confirmed = window.confirm(`Retire ${entry.name} from the active Bestiary? This keeps owned copies and history, but removes it from the active catalog.`);
    if (!confirmed) {
      restorePageScrollPosition(scrollPosition);
      return;
    }
    setRetiringIdentity(entry.identity);
    setCommonsError('');
    try {
      await adminRetireCard(entry.identity, true);
      setNoEligibleArtIdentity('');
      setSelectedIdentity('');
      setCandidates([]);
      notify(`${entry.name} was retired from the active Bestiary. Owned copies and history were kept.`, 'success');
      await load();
    } catch (cause) {
      setCommonsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRetiringIdentity('');
      restorePageScrollPosition(scrollPosition);
    }
  };

  const prepareCandidate = async (entry: CommonsArtEntry, candidate: Candidate, replaceExisting = false) => {
    manualBatchIdentity.current = '';
    setDownloading(candidate.source_image_url);
    setCommonsError('');
    try {
      const blob = candidate.source_provider === 'pixabay'
        ? await adminPixabayArtImage(candidate.download_url)
        : await (async () => {
          const response = await fetch(candidate.download_url, { credentials: 'omit' });
          if (!response.ok) throw new Error(`Image download failed (${response.status}).`);
          return response.blob();
        })();
      if (blob.size > 20 * 1024 * 1024) throw new Error('The source image is too large to preview safely.');
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type.toLowerCase())) {
        throw new Error('Bestiary animal artwork must be a still PNG, JPEG, or WebP image. GIFs and video are not accepted for base animals.');
      }
      const file = new File([blob], candidate.file_title.replace(/^File:/, '').slice(0, 180), { type: blob.type });
      setReview({ entry, candidate, file, token: crypto.randomUUID(), replaceExisting });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setCommonsError(message);
      setBatchRows((current) => current.map((row) => row.entry.identity === entry.identity ? { ...row, error: message } : row));
      if (batchReviewQueueRef.current[batchReviewIndexRef.current]?.entry.identity === entry.identity) {
        batchReviewQueueRef.current = [];
        batchReviewIndexRef.current = -1;
        setBatchReviewQueue([]);
        setBatchReviewIndex(-1);
      }
    } finally {
      setDownloading('');
    }
  };

  const startBatchReview = () => {
    manualBatchIdentity.current = '';
    const queue = batchRows.flatMap((row) => {
      const candidate = row.candidates.find((item) => item.source_image_url === row.selectedImageUrl);
      return candidate ? [{ entry: row.entry, candidate, replaceExisting: batchImageMode === 'replace' }] : [];
    });
    if (!queue.length) return;
    batchReviewQueueRef.current = queue;
    batchReviewIndexRef.current = 0;
    setBatchReviewQueue(queue);
    setBatchReviewIndex(0);
    setSelectedIdentity(queue[0].entry.identity);
    void prepareCandidate(queue[0].entry, queue[0].candidate, queue[0].replaceExisting);
  };

  const cancelBatchReview = () => {
    batchReviewQueueRef.current = [];
    batchReviewIndexRef.current = -1;
    setBatchReviewQueue([]);
    setBatchReviewIndex(-1);
    setReview(null);
  };

  const advanceReview = () => {
    setReview(null);
    if (!batchReviewQueueRef.current.length) return;
    const nextIndex = batchReviewIndexRef.current + 1;
    if (nextIndex >= batchReviewQueueRef.current.length) {
      batchReviewQueueRef.current = [];
      batchReviewIndexRef.current = -1;
      setBatchReviewQueue([]);
      setBatchReviewIndex(-1);
      notify('Batch review complete.', 'success');
      void load();
      onChanged();
      return;
    }
    batchReviewIndexRef.current = nextIndex;
    setBatchReviewIndex(nextIndex);
    const next = batchReviewQueueRef.current[nextIndex];
    setSelectedIdentity(next.entry.identity);
    void prepareCandidate(next.entry, next.candidate, next.replaceExisting);
  };

  const ensureReviewCanChange = () => {
    if (review && [...pendingImports.current.keys()].some((key) => key.startsWith(`${review.entry.identity}|`))) {
      throw new Error('The previous save needs confirmation. Retry the same crop before skipping or replacing this image.');
    }
  };
  const skipReview = () => {
    if (!review) return;
    ensureReviewCanChange();
    skipBatchEntry(review.entry.identity);
    notify(`${review.entry.name} skipped. No art or rarity was saved.`, 'success');
    advanceReview();
  };
  const replaceReviewImage = (file: File) => {
    if (!review) return;
    ensureReviewCanChange();
    setReview({ ...review, file, uploaded: true, token: crypto.randomUUID() });
  };

  const finishReview = (message: string) => {
    const currentBatchItem = batchReviewQueueRef.current[batchReviewIndexRef.current];
    const batchEntryIdentity = currentBatchItem?.entry.identity ?? manualBatchIdentity.current;
    const completedSingleReview = Boolean(singleReviewEntry && review?.entry.identity === singleReviewEntry.identity);
    const completionMessage = review?.replaceExisting
      ? `Updated the photo for ${review.entry.name}.`
      : message;
    notify(`${completionMessage}${review?.uploaded ? '' : ' Source and license attribution were saved.'}`, 'success');
    if (completedSingleReview) setSingleReviewOutcome('saved');
    setNoEligibleArtIdentity('');
    manualBatchIdentity.current = '';
    if (batchEntryIdentity) {
      processedBatchIdentities.current.add(batchEntryIdentity);
      setBatchRows((current) => current.map((row) => row.entry.identity === batchEntryIdentity
        ? { ...row, loading: false, selectedImageUrl: '', imported: true }
        : row));
      if (!currentBatchItem) {
        void load();
        onChanged();
      }
    } else {
      void load();
      onChanged();
    }
    advanceReview();
  };

  const saveImportedArt = async (file: File, selectedRarity?: Rarity, selectedAbilityId?: string) => {
    if (!review) return;
    const { entry, candidate } = review;
    if (!review.uploaded && !candidate) throw new Error('Choose a source image or upload an image before saving.');
    const rarity = selectedRarity ?? entry.rarity as Rarity;
    if (!['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'].includes(rarity)) {
      throw new Error('Choose a valid rarity before saving this image.');
    }
    const abilityId = selectedAbilityId ?? entry.complex_ability_id;
    if (!abilityId) throw new Error('Choose a Complex Mode ability before saving this animal.');
    const pendingKey = `${entry.identity}|${review.uploaded ? 'uploaded' : candidate?.source_image_url ?? 'source'}`;
    const digest = await digestFile(file);
    let pending = pendingImports.current.get(pendingKey);
    if (pending && pending.digest !== digest) {
      try {
        const status = await adminCommonsArtCatalog(entry.identity, 1, false);
        const current = status.entries.find((item) => item.identity === entry.identity);
        if (current?.shared_image_path === pending.path) {
          throw new Error('The previous crop has already been applied. Keep the same crop and retry to finish saving the rarity.');
        }
        if (!current?.shared_image_path || (review.replaceExisting && current.shared_image_path === entry.shared_image_path)) {
          await discardFreshUpload(pending.path);
          pendingImports.current.delete(pendingKey);
          pending = undefined;
        } else {
          throw new Error('Another shared image was saved for this animal. Refresh the importer.');
        }
      } catch (cause) {
        if (cause instanceof Error && /already applied|Another shared image/.test(cause.message)) throw cause;
        throw new Error('The previous save is still being confirmed. Retry with the same crop before changing it.');
      }
    }

    const path = pending?.path ?? await uploadSharedArt(file);
    if (!pending) pendingImports.current.set(pendingKey, { path, digest });
    const attribution: Omit<CommonsAttribution, 'imported_at'> | null = candidate ? {
      file_title: candidate.file_title,
      artist: candidate.artist,
      license_name: candidate.license_name,
      license_url: candidate.license_url,
      source_page_url: candidate.source_page_url,
      source_image_url: candidate.source_image_url,
      source_provider: candidate.source_provider,
      ...(review.replaceExisting ? { replace_existing: true } : {}),
    } : null;
    let artApplied = false;
    try {
      if (review.uploaded) await adminSetArt(entry.identity, path);
      else if (attribution) await adminApplyCommonsArt(entry.identity, path, attribution);
      else throw new Error('Source information is missing for this image.');
      artApplied = true;
    } catch (cause) {
      try {
        const status = await adminCommonsArtCatalog(entry.identity, 1, false);
        const current = status.entries.find((item) => item.identity === entry.identity);
        if (current?.shared_image_path === path && (review.uploaded || current.attribution?.source_page_url === candidate?.source_page_url)) {
          artApplied = true;
        }
        else if (current && !current.shared_image_path) {
          await discardFreshUpload(path);
          pendingImports.current.delete(pendingKey);
        }
      } catch {
        // The RPC result may be uncertain. Keep the uploaded object so a retry can reconcile it safely.
      }
      if (!artApplied) throw cause;
    }
    if (rarity !== entry.rarity || abilityId !== entry.complex_ability_id) {
      try {
        await adminUpdateAnimal(entry.identity, {
          element: rarity !== entry.rarity ? entry.element : null,
          power: rarity !== entry.rarity ? entry.power : null,
          rarity: rarity !== entry.rarity ? rarity : null,
          exclusive: entry.exclusive ?? false,
          updateStats: rarity !== entry.rarity,
          complexAbilityId: abilityId !== entry.complex_ability_id ? abilityId : null,
        });
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        throw new Error(`The image${review.uploaded ? '' : ' and attribution'} was saved, but the rarity or ability update was not confirmed: ${message}. Retry with the same crop to finish.`);
      }
    }
    pendingImports.current.delete(pendingKey);
  };

  return <>
    <div className="page-wrap">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Admin · openly licensed art</div>
          <h1>Animal art importer</h1>
          <p className="subhead">Search Pixabay wildlife photos, iNaturalist observations, or Wikimedia Commons. Review the species match and license, then crop and approve each image before it becomes shared game art.</p>
        </div>
      </div>
      <div className="notice cca-license-note">
        Commons and iNaturalist results must have an eligible Public Domain, CC0, CC BY, or CC BY-SA license. Pixabay results use its Content License. NonCommercial, NoDerivatives, unlicensed, and unclear images are excluded. Every source image still needs your review, crop, and approval. If no eligible image is found, you can upload your own art or retire the animal; retirement keeps owned copies and history.
      </div>
      <div className="panel cca-panel">
        <form className="cca-toolbar" onSubmit={applySearch}>
          <label className="field cca-search">
            <span><Search size={13} /> Search name or scientific name</span>
            <input className="input" value={queryDraft} onChange={(event) => setQueryDraft(event.target.value)} placeholder="For example, red fox" data-testid="input-commons-search" />
          </label>
          <button className="btn secondary" type="submit" disabled={loading} data-testid="button-commons-search"><Search size={15} />Search</button>
          <label className="ol-toggle cca-show-all">
            <input type="checkbox" checked={!missingOnly} onChange={(event) => { setPage(1); setMissingOnly(!event.target.checked); }} data-testid="toggle-commons-show-complete" />
            <span>Include animals with art</span>
          </label>
          <span className="pill" data-testid="text-commons-count">{total.toLocaleString()} {missingOnly ? 'animals still needing art' : 'animals'}</span>
        </form>
        <div className="cca-sourcebar" role="group" aria-label="Choose animal photo source">
          <span className="row-sub">Photo sources</span>
          <button
            type="button"
            className={`btn ${sourceProvider === 'wikimedia_commons' ? '' : 'secondary'}`}
            aria-pressed={sourceProvider === 'wikimedia_commons'}
            onClick={() => chooseSource('wikimedia_commons')}
            disabled={searching || Boolean(downloading) || Boolean(review) || batchSearching || Boolean(batchReviewQueue.length) || hasUnfinishedBatchRows}
            data-testid="button-art-source-commons"
          >Wikimedia Commons</button>
          <button
            type="button"
            className={`btn ${sourceProvider === 'inaturalist' ? '' : 'secondary'}`}
            aria-pressed={sourceProvider === 'inaturalist'}
            onClick={() => chooseSource('inaturalist')}
            disabled={searching || Boolean(downloading) || Boolean(review) || batchSearching || Boolean(batchReviewQueue.length) || hasUnfinishedBatchRows}
            data-testid="button-art-source-inaturalist"
          >iNaturalist</button>
          <button
            type="button"
            className={`btn ${sourceProvider === 'pixabay' ? '' : 'secondary'}`}
            aria-pressed={sourceProvider === 'pixabay'}
            onClick={() => chooseSource('pixabay')}
            disabled={searching || Boolean(downloading) || Boolean(review) || batchSearching || Boolean(batchReviewQueue.length) || hasUnfinishedBatchRows}
            data-testid="button-art-source-pixabay"
          >Pixabay</button>
          <span className="row-sub">{sourceProvider === 'pixabay'
            ? 'Batch review searches Pixabay · 10 photos per animal page · load more pages only when needed. Google Images is available per animal below.'
            : 'Batch review searches Commons and iNaturalist concurrently. Google Images is available per animal below.'}</span>
        </div>
        <div className="cca-modebar">
          <span className="pill">{batchImageMode === 'replace' ? 'Replace active art' : 'Batch review'}</span>
          <span className="row-sub">{batchImageMode === 'replace'
            ? 'Review 20 random active animals with existing photos. Choose a source image or use Google Images, upload a replacement, crop it, and save each one yourself.'
            : 'Batch search reviews several cards together; every image still needs your approval.'}</span>
        </div>

        {error && <div className="notice error" role="alert" data-testid="error-commons-catalog">{error}</div>}
        {loading ? <div className="loading-shimmer" style={{ height: 80 }} /> : batchMode ? <section className="cca-batch" aria-label="Batch art review">
          <div className="cca-batch-controls">
            <label className="field">
              <span>Batch task</span>
              <select
                className="input"
                value={batchImageMode}
                onChange={(event) => {
                  const nextMode = event.target.value as 'missing' | 'replace';
                  if (nextMode === batchImageMode) return;
                  setBatchImageMode(nextMode);
                  setBatchRows([]);
                  skippedBatchIdentities.current.clear();
                  processedBatchIdentities.current.clear();
                  setSkippedBatchCount(0);
                  if (nextMode === 'replace') {
                    setBatchSize(20);
                    setBatchOrder('random');
                  }
                }}
                disabled={batchSearching || Boolean(batchReviewQueue.length) || Boolean(review) || hasUnfinishedBatchRows}
                data-testid="select-commons-batch-task"
              >
                <option value="missing">Find missing art</option>
                <option value="replace">Replace current art · 20 random animals</option>
              </select>
            </label>
            <label className="field">
              <span>Batch order</span>
              <select className="input" value={batchOrder} onChange={event => setBatchOrder(event.target.value as 'alphabetical' | 'random')}
                disabled={batchImageMode === 'replace' || batchSearching || Boolean(batchReviewQueue.length) || hasUnfinishedBatchRows} data-testid="select-commons-batch-order">
                <option value="alphabetical">A–Z · current page</option>
                <option value="random">Random · all matching animals</option>
              </select>
            </label>
            <label className="field">
              <span>Batch size</span>
              <select className="input" value={batchSize} onChange={(event) => setBatchSize(Number(event.target.value))} disabled={batchImageMode === 'replace' || batchSearching || Boolean(batchReviewQueue.length)} data-testid="select-commons-batch-size">
                {BATCH_SIZES.map((size) => <option value={size} key={size}>{size} cards</option>)}
              </select>
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => void searchBatch()}
              disabled={batchSearching || loading || Boolean(batchReviewQueue.length) || hasUnfinishedBatchRows}
              data-testid="button-commons-search-batch"
            >
              {batchSearching ? <LoaderCircle className="cca-spin" size={15} /> : <Search size={15} />}
              {batchSearching
                ? batchImageMode === 'replace' ? 'Loading animals…' : 'Searching batch…'
                : batchImageMode === 'replace'
                  ? batchRows.length ? 'Load next 20 animals' : 'Load 20 random animals'
                  : batchRows.length ? 'Search next batch' : 'Search batch'}
            </button>
            <button
              type="button"
              className="btn secondary"
              onClick={openSingleReview}
              disabled={batchSearching || loading || Boolean(batchReviewQueue.length) || Boolean(review) || hasUnfinishedBatchRows || singleReviewLoading}
              data-testid="button-commons-single-review"
            >
              <ImagePlus size={15} /> Review one random animal
            </button>
            {skippedBatchCount > 0 && <button type="button" className="btn ghost" onClick={clearBatchSkips} disabled={batchSearching || Boolean(batchReviewQueue.length)} data-testid="button-commons-clear-skips">
              Clear skipped ({skippedBatchCount})
            </button>}
          </div>
          <p className="row-sub cca-batch-hint">
              {batchImageMode === 'replace'
                ? 'Loads 20 random active animals that already have shared art. Current photos stay unchanged until you crop and save a replacement. Open Google Images below, then upload the photo you choose; replacements are never applied automatically.'
                : <>{batchOrder === 'random' ? 'Randomly selects animals missing artwork across the whole catalog, excluding cards already reviewed in this session.' : `Searches missing-art cards on page ${page}.`} {sourceProvider === 'pixabay' ? 'Searches one Pixabay page per animal, one animal at a time. Each animal has its own photo page controls. No images are imported automatically.' : 'Searches Wikimedia Commons and iNaturalist at the same time, up to two animals at once. Eligible images from either source appear together.'} Open Google Images from an animal card below to search manually; those results are not imported automatically. You can retire any animal in the batch unless an image is selected. Retirement keeps owned copies and history.</>}
          </p>
          {batchSearching && <div className="cca-batch-progress" role="status">
            <LoaderCircle className="cca-spin" size={16} /> Searching {sourceProvider === 'pixabay' ? 'Pixabay' : 'Commons and iNaturalist'}: {batchRows.filter((row) => !row.loading).length} of {batchRows.length} cards ready…
          </div>}
          {batchRows.length > 0 ? <>
            <div className="cca-batch-grid">
              {visibleBatchRows.length ? visibleBatchRows.map((row) => <article className={`cca-batch-row ${row.imported ? 'imported' : ''} ${row.retired ? 'retired' : ''}`} key={row.entry.identity} aria-disabled={row.retired} data-testid={`commons-batch-row-${row.entry.id}`}>
                <div className="cca-batch-row-heading">
                  <div>
                     <div className="cca-name-line">
                       <h3>{row.entry.name}</h3>
                       <button type="button" className="btn ghost cca-rename-button" onClick={() => beginRename(row.entry, 'batch')}
                         disabled={renameBusy || batchSearching || Boolean(batchReviewQueue.length) || Boolean(review) || Boolean(downloading) || row.retired}
                         data-testid={`button-commons-rename-${row.entry.id}`}>Rename</button>
                     </div>
                    <p className="row-sub">{row.entry.species}{row.entry.scientific_name ? ` · ${row.entry.scientific_name}` : ''}</p>
                     {renameIdentity === row.entry.identity && renameSource === 'batch' && <form className="cca-rename-form" onSubmit={(event) => { event.preventDefault(); void saveRename(row.entry); }}>
                       <label className="sr-only" htmlFor={`commons-rename-batch-${row.entry.id}`}>New animal name</label>
                       <input id={`commons-rename-batch-${row.entry.id}`} className="input" value={renameDraft} maxLength={80}
                         onChange={(event) => setRenameDraft(event.target.value)} disabled={renameBusy}
                         data-testid={`input-commons-rename-batch-${row.entry.id}`} />
                       <button type="submit" className="btn" disabled={renameBusy || !renameDraft.trim()}>{renameBusy ? 'Saving…' : 'Save name'}</button>
                       <button type="button" className="btn secondary" onClick={cancelRename} disabled={renameBusy}>Cancel</button>
                     </form>}
                  </div>
                  {row.imported
                      ? <span className="cca-entry-status complete"><Check size={13} /> Imported</span>
                      : <div className="cca-batch-row-actions">
                        {row.retired && <span className="cca-entry-status retired"><Check size={13} /> Retired</span>}
                        {!row.retired && <a
                          className="btn secondary cca-skip cca-google-images-link"
                          href={googleImagesSearchUrl(row.entry.name, row.entry.scientific_name)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Search Google Images for ${row.entry.name}`}
                          title={`Search Google Images for ${row.entry.name}`}
                          data-testid={`link-google-images-batch-${row.entry.id}`}
                        >
                          <Search size={13} />
                          <span className="cca-google-images-long">Google Images</span>
                          <span className="cca-google-images-short">Google</span>
                          <ExternalLink size={12} />
                        </a>}
                        {!row.retired && <button
                          type="button"
                          className="btn secondary cca-skip"
                          onClick={() => void pasteManualUpload(row.entry)}
                          disabled={batchSearching || row.retiring || row.imported || Boolean(review) || Boolean(downloading) || Boolean(batchReviewQueue.length) || Boolean(clipboardPasteIdentity)}
                          aria-label={`Paste an image for ${row.entry.name}`}
                          title="Copy an image, then click to import it from your clipboard"
                          data-testid={`button-commons-paste-${row.entry.id}`}
                        >
                          {clipboardPasteIdentity === row.entry.identity ? <LoaderCircle className="cca-spin" size={13} /> : <ImagePlus size={13} />}
                          {clipboardPasteIdentity === row.entry.identity ? 'Reading…' : 'Paste image'}
                        </button>}
                        {!row.retired && batchImageMode === 'replace' && <button
                          type="button"
                          className="btn secondary cca-skip"
                          onClick={() => beginManualUpload(row.entry, true)}
                          disabled={batchSearching || row.retiring || Boolean(review) || Boolean(downloading) || Boolean(batchReviewQueue.length)}
                          data-testid={`button-commons-upload-replacement-${row.entry.id}`}
                        >
                          <ImagePlus size={13} /> Upload replacement
                        </button>}
                        <button type="button" className="btn ghost cca-skip" onClick={() => skipBatchEntry(row.entry.identity)} disabled={batchSearching || Boolean(batchReviewQueue.length) || row.retiring || row.retired} data-testid={`button-commons-skip-${row.entry.id}`}>Skip for now</button>
                      </div>}
                </div>
                {pasteTargetIdentity === row.entry.identity && !row.retired && <div className="cca-paste-zone">
                  <p>Clipboard access was unavailable or no image was found. Copy the image itself, tap the box, then paste.</p>
                  <div
                    className="cca-paste-target"
                    role="textbox"
                    aria-label={`Paste a copied image for ${row.entry.name}`}
                    aria-multiline="false"
                    tabIndex={0}
                    contentEditable
                    suppressContentEditableWarning
                    data-placeholder="Tap here, then paste the image"
                    onPaste={(event) => handlePastedImage(event, row.entry)}
                    data-testid={`paste-target-commons-${row.entry.id}`}
                  />
                  <button type="button" className="btn ghost cca-skip" onClick={() => setPasteTargetIdentity('')}>Cancel</button>
                </div>}
                {row.retired && <div className="notice cca-retired-notice" role="status">Retired from the active Bestiary. Art selection and repeat actions are disabled; owned copies and history remain.</div>}
                {batchImageMode === 'replace' && !row.imported && row.entry.shared_image_path && !row.retired && <BatchCurrentArtPreview path={row.entry.shared_image_path} name={row.entry.name} />}
                {row.loading ? <div className="cca-batch-progress"><LoaderCircle className="cca-spin" size={15} />{sourceProvider === 'pixabay' ? 'Loading Pixabay photos…' : 'Searching both sources…'}</div>
                  : row.imported ? <p className="cca-batch-imported-note">{batchImageMode === 'replace' ? 'Replacement photo saved to the catalog.' : 'Shared art saved to the catalog.'}</p>
                      : row.error ? <div className="cca-batch-error">
                        <div className="notice error" role="alert">{row.error}</div>
                        <button type="button" className="btn secondary cca-batch-retry" onClick={() => void retryBatchEntry(row.entry)} disabled={batchSearching || Boolean(batchReviewQueue.length) || row.retired} data-testid={`button-commons-retry-${row.entry.id}`}>
                          {batchSearching ? <LoaderCircle className="cca-spin" size={14} /> : <Search size={14} />}
                          {sourceProvider === 'pixabay' ? 'Retry Pixabay search' : 'Retry both searches'}
                        </button>
                      </div>
                        : row.noEligibleArt ? <div className="cca-no-candidate">
                          <p>{batchImageMode === 'replace'
                            ? sourceProvider === 'pixabay' ? 'No eligible Pixabay photos on this page. Try another page or upload a replacement photo.'
                              : 'No eligible art found on Wikimedia Commons or iNaturalist. Upload a replacement photo or use Google Images above.'
                            : sourceProvider === 'pixabay' ? 'No eligible Pixabay photos on this page. Try another page if available, upload your own image, or retire this animal.'
                              : 'No eligible art found on Wikimedia Commons or iNaturalist. Upload your own image or retire this animal.'}</p>
                          {batchImageMode !== 'replace' && <button type="button" className="btn secondary" onClick={() => beginManualUpload(row.entry, true)} disabled={batchSearching || row.retiring || row.retired || Boolean(review) || Boolean(downloading) || Boolean(batchReviewQueue.length)} data-testid={`button-commons-upload-${row.entry.id}`}>
                            <ImagePlus size={14} /> Upload image
                          </button>}
                        </div>
                        : row.candidates.length ? <>
                          {row.sourceWarning && <div className="notice" role="status">Art was found from one source; the other source could not be fully searched. Review the available candidates. {row.sourceWarning}</div>}
                          <div className="cca-batch-candidates">
                        {row.candidates.map((candidate, index) => {
                          const isChosen = row.selectedImageUrl === candidate.source_image_url;
                          return <article className={`cca-batch-candidate ${isChosen ? 'chosen' : ''}`} key={candidate.source_image_url}>
                            <div className="cca-batch-image" role="img" aria-label={`Preview of ${candidate.file_title}`}>
                              <img src={candidate.preview_url} alt={`${row.entry.name} candidate ${index + 1}: ${candidate.file_title}`} loading="lazy" referrerPolicy="no-referrer" />
                              <span>Image preview</span>
                            </div>
                            <div className="cca-batch-candidate-copy">
                              <strong title={candidate.file_title}>{candidate.file_title.replace(/^File:/, '')}</strong>
                              <span><b>Source:</b> {artSourceLabel(candidate.source_provider)}</span>
                              <span><b>License:</b> {candidate.license_name}</span>
                              <span><b>Credit:</b> {candidate.artist || 'No author listed'}</span>
                              {candidate.attribution_required && <span className="cca-credit-required">Attribution required</span>}
                              <a href={candidate.source_page_url} target="_blank" rel="noreferrer">Inspect source page <ExternalLink size={11} /></a>
                              <a href={candidate.license_url} target="_blank" rel="noreferrer">{candidate.source_provider === 'inaturalist' && candidate.license_name !== 'CC0' ? 'License guidance' : 'Read license'} <ExternalLink size={11} /></a>
                              <button
                                type="button"
                                className={`btn ${isChosen ? '' : 'secondary'}`}
                                disabled={batchSearching || Boolean(batchReviewQueue.length) || Boolean(review) || Boolean(downloading) || row.retired}
                                aria-pressed={isChosen}
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  setBatchRows((current) => current.map((item) => item.entry.identity === row.entry.identity
                                    ? item.retired ? item : { ...item, selectedImageUrl: isChosen ? '' : candidate.source_image_url }
                                    : item));
                                }}
                                data-testid={`button-commons-select-${row.entry.id}-${index}`}
                              >
                                {isChosen ? <><Check size={14} /> Approved</> : 'Choose this image'}
                              </button>
                            </div>
                          </article>;
                        })}
                          </div>
                        </>
                        : <div className="notice error" role="alert">The searches could not be confirmed. This animal remains active; retry the batch later.</div>}
                {sourceProvider === 'pixabay' && !row.imported && row.pageCount > 1 && <div className="cca-pagination" aria-label={`${row.entry.name} photo pages`}>
                  <button type="button" className="btn secondary" onClick={() => void retryBatchEntry(row.entry, row.page - 1)} disabled={batchSearching || row.page <= 1 || Boolean(row.selectedImageUrl) || Boolean(batchReviewQueue.length) || Boolean(review) || Boolean(downloading) || row.retired} data-testid={`button-pixabay-batch-prev-${row.entry.id}`}><ArrowLeft size={14} />Previous</button>
                  <span className="row-sub">Page {row.page} of {row.pageCount} · 10 photos per page{row.selectedImageUrl ? ' · Deselect the image to change pages' : ''}</span>
                  <button type="button" className="btn secondary" onClick={() => void retryBatchEntry(row.entry, row.page + 1)} disabled={batchSearching || row.page >= row.pageCount || Boolean(row.selectedImageUrl) || Boolean(batchReviewQueue.length) || Boolean(review) || Boolean(downloading) || row.retired} data-testid={`button-pixabay-batch-next-${row.entry.id}`}>Next<ArrowRight size={14} /></button>
                </div>}
                {batchImageMode === 'missing' && !row.imported && <div className="cca-batch-retire">
                  <p className="cca-batch-imported-note">
                    {row.retired
                      ? 'This animal was retired from the active catalog.'
                      : row.selectedImageUrl
                      ? 'Deselect the approved image before retiring this animal.'
                      : 'Retiring removes this animal from the active Bestiary, with or without artwork. Existing copies and history are kept.'}
                  </p>
                  {row.retireError && <div className="notice error" role="alert">{row.retireError}</div>}
                  <button
                    type="button"
                    className="btn danger cca-retire"
                    onClick={() => void retireBatchEntry(row.entry)}
                    disabled={row.retired || row.retiring || Boolean(row.selectedImageUrl) || batchSearching || Boolean(batchReviewQueue.length)}
                    title={row.retired ? 'This animal has already been retired.' : row.selectedImageUrl ? 'Deselect the approved image before retiring this animal.' : 'Retire this animal from the Bestiary.'}
                    data-testid={`button-commons-retire-${row.entry.id}`}
                  >
                    {row.retiring ? <LoaderCircle className="cca-spin" size={14} /> : null}
                    {row.retired ? 'Retired' : row.retiring ? 'Retiring…' : 'Retire from Bestiary'}
                  </button>
                </div>}
              </article>) : <div className="cca-empty"><Check size={26} /><h2>{batchImageMode === 'replace' ? 'No animals in this batch' : 'All animals in this batch are retired'}</h2><p>{batchImageMode === 'replace' ? 'Load another batch to review different active animal photos.' : 'Retired animals have been removed from this view. Their owned copies and history remain.'}</p></div>}
            </div>
            <div className="cca-batch-footer">
              <span className="row-sub">{batchRows.filter((row) => row.selectedImageUrl && !row.imported).length} {batchImageMode === 'replace' ? 'replacement photo(s)' : 'image(s)'} approved for review</span>
              <button type="button" className="btn" onClick={startBatchReview} disabled={!batchRows.some((row) => row.selectedImageUrl && !row.imported) || Boolean(batchReviewQueue.length) || Boolean(downloading)} data-testid="button-commons-review-batch">
                {downloading && batchReviewQueue.length ? <LoaderCircle className="cca-spin" size={15} /> : <Check size={15} />}
                {batchImageMode === 'replace' ? 'Review & crop replacements' : 'Review & crop approved images'}
              </button>
            </div>
            {batchReviewQueue.length > 0 && <p className="row-sub" role="status">Batch approval {batchReviewIndex + 1} of {batchReviewQueue.length}. Save or skip each image to continue. Skipping saves no art or rarity changes.</p>}
          </> : <div className="cca-empty">
            <Search size={27} />
            <h2>{batchImageMode === 'replace' ? 'Review existing animal photos' : 'Search a batch of missing-art cards'}</h2>
            <p>{batchImageMode === 'replace'
              ? 'Load 20 random active animals with current photos, compare them with new source images, and explicitly crop and save any replacements. Google Images can be opened per animal for manual photo selection.'
              : <>Choose a batch size and search. {sourceProvider === 'pixabay' ? 'Pixabay photos will appear with 10 results per animal page' : 'Eligible images from Wikimedia Commons and iNaturalist will be shown together'}, with license and credit details, so you can approve several before cropping and saving.</>}</p>
          </div>}
        </section> : entries.length ? <div className="cca-layout">
          <section className="cca-entry-list" aria-label="Catalog animals">
            {entries.map((entry) => {
              const isSelected = entry.identity === selectedIdentity;
              return <button
                key={entry.identity}
                type="button"
                className={`cca-entry ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedIdentity(entry.identity);
                  setCandidates([]);
                  setCandidatePage(1);
                  setCandidatePageCount(1);
                  setPixabayTotal(0);
                  setPixabayTotalHits(0);
                  setCommonsError('');
                  setNoEligibleArtIdentity('');
                }}
                data-testid={`commons-animal-${entry.id}`}
              >
                <span className="cca-entry-name">{entry.name}</span>
                <span className="cca-entry-meta">{entry.species}{entry.scientific_name ? ` · ${entry.scientific_name}` : ''}</span>
                <span className={`cca-entry-status ${entry.shared_image_path ? 'complete' : ''}`}>
                  {entry.shared_image_path ? <><Check size={13} /> Shared art present</> : <><ImagePlus size={13} /> Needs art</>}
                </span>
              </button>;
            })}
          </section>
          <section className="cca-review" aria-label={`${sourceLabel} image candidates`}>
            {selected ? <>
              <div className="cca-review-title">
                <div><div className="eyebrow">Selected animal</div>
                  <div className="cca-name-line">
                    <h2>{selected.name}</h2>
                    <button type="button" className="btn ghost cca-rename-button" onClick={() => beginRename(selected, 'selected')}
                      disabled={renameBusy || batchSearching || Boolean(batchReviewQueue.length) || Boolean(review) || Boolean(downloading)}
                      data-testid={`button-commons-rename-${selected.id}`}>Rename</button>
                  </div>
                  <p className="row-sub">{selected.species}{selected.scientific_name ? ` · ${selected.scientific_name}` : ''}</p>
                  {renameIdentity === selected.identity && renameSource === 'selected' && <form className="cca-rename-form" onSubmit={(event) => { event.preventDefault(); void saveRename(selected); }}>
                    <label className="sr-only" htmlFor={`commons-rename-selected-${selected.id}`}>New animal name</label>
                    <input id={`commons-rename-selected-${selected.id}`} className="input" value={renameDraft} maxLength={80}
                      onChange={(event) => setRenameDraft(event.target.value)} disabled={renameBusy}
                      data-testid={`input-commons-rename-selected-${selected.id}`} />
                    <button type="submit" className="btn" disabled={renameBusy || !renameDraft.trim()}>{renameBusy ? 'Saving…' : 'Save name'}</button>
                    <button type="button" className="btn secondary" onClick={cancelRename} disabled={renameBusy}>Cancel</button>
                  </form>}
                </div>
                <div className="cca-review-actions">
                  <a
                    className="btn secondary"
                    href={googleImagesSearchUrl(selected.name, selected.scientific_name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="link-google-images-selected"
                  >
                    <Search size={15} /> Search Google Images <ExternalLink size={13} />
                  </a>
                  <button className="btn secondary" type="button" onClick={() => void findImages(selected)} disabled={searching || Boolean(selected.shared_image_path)} data-testid="button-commons-find">
                    {searching && !searchingBothSources ? <LoaderCircle className="cca-spin" size={15} /> : <ImagePlus size={15} />}
                    {searching && !searchingBothSources ? 'Searching…' : `Find ${sourceLabel} images`}
                  </button>
            <button className="btn" type="button" onClick={() => void auditBothSources(selected)} disabled={searching || Boolean(selected.shared_image_path)} data-testid="button-art-audit-both">
                    {searchingBothSources ? <LoaderCircle className="cca-spin" size={15} /> : <Search size={15} />}
              {searchingBothSources ? 'Checking both…' : 'Check Commons + iNaturalist'}
                  </button>
                </div>
              </div>
              {selected.shared_image_path && <div className="notice">This card already has shared art. The importer will not replace it.</div>}
              {commonsError && <div className="notice error" role="alert" data-testid="error-commons-search">{commonsError}</div>}
              {!searching && !candidates.length && (commonsError.startsWith('No eligible ') || noEligibleArtIdentity === selected.identity) && !selected.shared_image_path && (sourceProvider !== 'pixabay' || candidatePageCount <= 1) && <div className="cca-no-candidate">
                <p>No usable source image is available in this search. You can upload your own image and review its crop before saving.</p>
                <div className="cca-review-actions">
                  <button type="button" className="btn secondary" onClick={() => beginManualUpload(selected)} disabled={Boolean(review) || Boolean(downloading) || retiringIdentity === selected.identity} data-testid="button-commons-upload-selected">
                    <ImagePlus size={14} /> Upload image
                  </button>
                  {noEligibleArtIdentity === selected.identity && <button type="button" className="btn danger" onClick={() => void retireSingleNoArt(selected)} disabled={retiringIdentity === selected.identity} data-testid="button-commons-retire-selected">
                    {retiringIdentity === selected.identity ? <LoaderCircle className="cca-spin" size={14} /> : null}
                    {retiringIdentity === selected.identity ? 'Retiring…' : 'Retire from Bestiary'}
                  </button>}
                </div>
              </div>}
              {searching && <div className="loading-shimmer" style={{ height: 120 }} />}
              {!searching && candidates.length > 0 && <div className="cca-candidate-grid">
                {displayedCandidates.map((candidate) => <article className="cca-candidate" key={candidate.source_image_url}>
                  <div className="cca-candidate-image" role="img" aria-label={`Preview of ${candidate.file_title}`}>
                    <img src={candidate.preview_url} alt={candidate.file_title} loading="lazy" referrerPolicy="no-referrer" />
                    <span>{artSourceLabel(candidate.source_provider)} preview</span>
                  </div>
                  <div className="cca-candidate-copy">
                    <strong title={candidate.file_title}>{candidate.file_title.replace(/^File:/, '')}</strong>
                    <span><b>Source:</b> {artSourceLabel(candidate.source_provider)}</span>
                    <span><b>License:</b> {candidate.license_name}</span>
                    <span><b>Credit:</b> {candidate.artist || 'No author listed'}</span>
                    {candidate.attribution_required && <span className="cca-credit-required">Attribution required</span>}
                    <a href={candidate.source_page_url} target="_blank" rel="noreferrer">Inspect source page <ExternalLink size={11} /></a>
                    <a href={candidate.license_url} target="_blank" rel="noreferrer">{candidate.source_provider === 'inaturalist' && candidate.license_name !== 'CC0' ? 'License guidance' : 'Read license'} <ExternalLink size={11} /></a>
                    <button className="btn secondary" type="button" disabled={Boolean(downloading) || Boolean(selected.shared_image_path)} onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void prepareCandidate(selected, candidate);
                    }} data-testid={`button-commons-choose-${(candidatePage - 1) * 10 + displayedCandidates.indexOf(candidate)}`}>
                      {downloading === candidate.source_page_url ? <LoaderCircle className="cca-spin" size={14} /> : <Check size={14} />}
                      {downloading === candidate.source_image_url ? 'Preparing…' : 'Review & crop'}
                    </button>
                  </div>
                </article>)}
              </div>}
              {!searching && (candidates.length > 0 || candidatePageCount > 1) && <div className="cca-pagination" aria-label="Image result pages">
                <button className="btn secondary" type="button" onClick={() => sourceProvider === 'pixabay' ? void findImages(selected, candidatePage - 1) : setCandidatePage((current) => Math.max(1, current - 1))} disabled={searching || candidatePage <= 1} data-testid="button-art-results-prev"><ArrowLeft size={14} />Previous</button>
                <span className="row-sub">
                  {sourceProvider === 'pixabay'
                    ? `Page ${candidatePage} of ${candidatePageCount} · first ${pixabayTotalHits.toLocaleString()} of ${pixabayTotal.toLocaleString()} matching photos`
                    : `Page ${candidatePage} of ${candidatePageCount} · 10 images per page`}
                </span>
                <button className="btn secondary" type="button" onClick={() => sourceProvider === 'pixabay' ? void findImages(selected, candidatePage + 1) : setCandidatePage((current) => Math.min(candidatePageCount, current + 1))} disabled={searching || candidatePage >= candidatePageCount} data-testid="button-art-results-next">Next<ArrowRight size={14} /></button>
              </div>}
            </> : <div className="cca-empty"><ImagePlus size={28} /><h2>Choose an animal</h2><p>Search {sourceLabel} image candidates, inspect their source and license, then review the crop before import.</p></div>}
          </section>
        </div> : <div className="cca-empty"><Check size={26} /><h2>{missingOnly && !query ? 'No animals need art' : 'No matches'}</h2><p>{missingOnly && !query ? 'Every active animal currently in the catalog already has shared art.' : 'Try another animal or scientific name.'}</p></div>}

        <div className="cca-pagination">
          <button className="btn secondary" type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={loading || batchSearching || hasUnfinishedBatchRows || page <= 1} data-testid="button-commons-prev"><ArrowLeft size={14} />Previous</button>
          <span className="row-sub">Page {page} of {pages}</span>
          <button className="btn secondary" type="button" onClick={() => setPage((current) => Math.min(pages, current + 1))} disabled={loading || batchSearching || hasUnfinishedBatchRows || page >= pages} data-testid="button-commons-next">Next<ArrowRight size={14} /></button>
          <button className="btn ghost" type="button" onClick={() => void load()} disabled={loading} data-testid="button-commons-refresh"><RefreshCw size={14} />Refresh</button>
        </div>
      </div>
    </div>
    <input
      ref={manualUploadInput}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      hidden
      onChange={handleManualUpload}
      data-testid="input-commons-manual-upload"
    />
    <Dialog open={singleReviewOpen} onOpenChange={(open) => { if (!open) closeSingleReview(); }}>
      <DialogContent className="cca-single-dialog" data-testid="dialog-commons-single-review">
        <DialogHeader>
          <DialogTitle>Single animal art review</DialogTitle>
          <DialogDescription>
            Review one random active animal. Uploading artwork opens the crop editor; nothing changes until you save it.
          </DialogDescription>
        </DialogHeader>
        {singleReviewLoading && <div className="cca-single-loading" role="status"><LoaderCircle className="cca-spin" size={18} /> Loading a random animal…</div>}
        {singleReviewError && <div className="notice error" role="alert" data-testid="error-commons-single-review">{singleReviewError}</div>}
        {singleReviewEntry && <>
          <div className="cca-single-animal">
            <div className="cca-single-art">
              {singleReviewImageUrl
                ? <img src={singleReviewImageUrl} alt={`Current shared artwork for ${singleReviewEntry.name}`} />
                : <span>{singleReviewEntry.shared_image_path ? 'Loading current artwork…' : 'No shared artwork yet'}</span>}
            </div>
            <div>
              <div className="eyebrow">Random active animal</div>
              <h3>{singleReviewEntry.name}</h3>
              <p className="row-sub">{singleReviewEntry.species}{singleReviewEntry.scientific_name ? ` · ${singleReviewEntry.scientific_name}` : ''}</p>
              <p className="row-sub">{singleReviewEntry.shared_image_path ? 'Shared artwork is currently published.' : 'This animal needs shared artwork.'}</p>
            </div>
          </div>
          {singleReviewOutcome ? <div className="soft-panel cca-single-outcome" role="status" data-testid="text-commons-single-outcome">
            <strong>{singleReviewOutcome === 'saved' ? `Artwork saved for ${singleReviewEntry.name}.` : `${singleReviewEntry.name} was removed from the active Bestiary.`}</strong>
            <p className="row-sub">Would you like to load another random animal?</p>
            <div className="cca-single-actions">
              <button type="button" className="btn" onClick={() => void loadSingleReviewAnimal(singleReviewEntry.identity)} disabled={singleReviewLoading}>
                {singleReviewLoading ? <LoaderCircle className="cca-spin" size={15} /> : <RefreshCw size={15} />} Load another random animal
              </button>
              <button type="button" className="btn secondary" onClick={closeSingleReview}>Done</button>
            </div>
          </div> : <>
            {singleReviewDeleteConfirm ? <div className="notice error cca-single-delete-confirm" data-testid="confirm-commons-single-remove">
              <strong>Remove {singleReviewEntry.name} from the active Bestiary?</strong>
              <p>It will no longer appear in the public Bestiary or crate drops. Players keep owned copies and history; you can restore it later from Show removed cards.</p>
              <div className="cca-single-actions">
                <button type="button" className="btn secondary" onClick={() => setSingleReviewDeleteConfirm(false)} disabled={singleReviewRetiring}>Keep animal</button>
                <button type="button" className="btn danger" onClick={() => void retireFromSingleReview()} disabled={singleReviewRetiring} data-testid="button-commons-single-confirm-remove">
                  {singleReviewRetiring ? <LoaderCircle className="cca-spin" size={15} /> : <Trash2 size={15} />} {singleReviewRetiring ? 'Removing…' : 'Confirm removal'}
                </button>
              </div>
            </div> : <div className="cca-single-actions">
              <button type="button" className="btn" onClick={() => beginManualUpload(singleReviewEntry, false)} disabled={Boolean(review) || Boolean(downloading) || singleReviewRetiring} data-testid="button-commons-single-upload">
                <ImagePlus size={15} /> Upload, crop, and save artwork
              </button>
              <button type="button" className="btn secondary" onClick={() => void loadSingleReviewAnimal(singleReviewEntry.identity)} disabled={singleReviewLoading || singleReviewRetiring} data-testid="button-commons-single-skip">
                {singleReviewLoading ? <LoaderCircle className="cca-spin" size={15} /> : null} Skip for now
              </button>
              <button type="button" className="btn danger" onClick={() => setSingleReviewDeleteConfirm(true)} disabled={singleReviewRetiring} data-testid="button-commons-single-remove">
                <Trash2 size={15} /> Remove from Bestiary
              </button>
            </div>}
          </>}
        </>}
        {singleReviewError && !singleReviewEntry && <div className="cca-single-actions">
          <button type="button" className="btn secondary" onClick={() => { singleReviewExcludedIdentities.current.clear(); void loadSingleReviewAnimal(); }} disabled={singleReviewLoading}>
            <RefreshCw size={15} /> Start over
          </button>
          <button type="button" className="btn secondary" onClick={closeSingleReview}><ArrowLeft size={15} />Back</button>
        </div>}
      </DialogContent>
    </Dialog>
    {review && <QuickArtDialog
      key={review.token}
      entry={entryAsCatalogItem(review.entry)}
      file={review.file}
      outputFormat="image/webp"
      allowRarityChange={Boolean(batchReviewQueue.length) || !review.replaceExisting}
      initialRarity={review.entry.rarity as Rarity}
      onSave={saveImportedArt}
      allowAbilityChange
      initialAbilityId={review.entry.complex_ability_id}
      onSkip={batchReviewQueue.length ? skipReview : undefined}
      onReplace={batchReviewQueue.length ? replaceReviewImage : undefined}
      footerNote={review.replaceExisting
        ? batchReviewQueue.length
          ? review.uploaded
             ? 'Your cropped photo replaces the shared art without source attribution. You can also change the animal rarity or Complex Mode ability for this animal and all owned copies.'
             : 'The cropped photo and source credit replace the shared art. You can also change the animal rarity or Complex Mode ability for this animal and all owned copies.'
          : review.uploaded
             ? 'Your cropped photo will replace the current shared art without source attribution. You can also change the Complex Mode ability for this animal and all owned copies.'
             : 'The cropped photo and source credit will replace the current shared art. You can also change the Complex Mode ability for this animal and all owned copies.'
        : review.uploaded
        ? review.candidate
           ? 'Saving applies your uploaded crop, selected rarity, and Complex Mode ability to this shared animal, without the previous suggested image’s attribution. Player art and history are kept.'
           : 'Your uploaded crop, selected rarity, and Complex Mode ability will be saved as shared animal art without source attribution. Player art and history are kept.'
         : 'The cropped image, source credit, selected rarity, and Complex Mode ability will be applied to the shared animal catalog. Player art and history are kept.'}
      stepLabel={batchReviewQueue.length ? `Batch review ${batchReviewIndex + 1} of ${batchReviewQueue.length}` : undefined}
      close={() => {
        if (batchReviewQueueRef.current.length) cancelBatchReview();
        else {
          manualBatchIdentity.current = '';
          manualUploadTarget.current = null;
          setReview(null);
        }
      }}
      done={finishReview}
    />}
  </>;
}
