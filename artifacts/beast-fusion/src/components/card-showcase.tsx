import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { ArrowLeft, ArrowRight, Clock3, Heart, LoaderCircle, Search, Sparkles, Trophy } from 'lucide-react';
import {
  getGetCardShowcaseQueryKey,
  useCreateCardShowcaseListing,
  useGetCardShowcase,
  useLikeCardShowcaseListing,
  useRemoveCardShowcaseListing,
} from '@workspace/api-client-react';
import type { CardShowcaseCard, CardShowcaseEntry, GetCardShowcaseSort } from '@workspace/api-client-react';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { CardEffectsToggle } from '@/components/card-effects-toggle';
import { CardPageSizeSelect, type CardPageSize } from '@/components/card-page-size-select';
import { CARD_RARITIES, RARITY_LABEL } from '@/lib/card-rarity';
import type { CardRecord } from '@/lib/beast-db';
import { filterAndSortCollectionCards, type CollectionCardFilters } from '@/lib/collection-card-query';
import type { CardCosmetics } from '@/lib/cosmetics-db';
import './card-showcase.css';

type ShowcaseProps = {
  accessToken: string;
  currentUserId: string;
  notify: (text: string, tone?: 'error' | 'success') => void;
  refresh: () => void;
};
type PageProps = ShowcaseProps & {
  cards: CardRecord[];
  cardsLoading?: boolean;
};

const pickerElements = ['Air', 'Water', 'Earth'] as const;
const initialPickerFilters: CollectionCardFilters = {
  search: '',
  element: 'All',
  category: 'All',
  rarity: 'All',
  finish: 'All',
  origin: 'all',
  fusionArt: 'all',
  sort: 'newest',
};

const sortLabels: Record<GetCardShowcaseSort, string> = {
  most_liked: 'Most liked',
  random: 'Random picks',
  newest: 'Newest',
  rising: 'Rising today',
};

function requestHeaders(accessToken: string): RequestInit {
  return { headers: { Authorization: `Bearer ${accessToken}` } };
}

function publicSpecimen(card: CardShowcaseCard): SpecimenLike {
  return {
    id: card.id,
    name: card.name,
    element: card.element,
    secondary_element: card.secondary_element,
    tertiary_element: card.tertiary_element,
    rarity: card.rarity,
    category: card.category,
    species: card.species || card.name,
    scientific_name: card.scientific_name,
    power: card.power,
    is_golden: card.is_golden,
    is_monochrome: card.is_monochrome,
    standalone_variant_id: card.standalone_variant_id,
    art_seed: card.art_seed ?? undefined,
    crop_x: card.crop_x ?? undefined,
    crop_y: card.crop_y ?? undefined,
    crop_zoom: card.crop_zoom ?? undefined,
    cosmetics: card.cosmetics as CardCosmetics,
  };
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(new Date(value));
}

function ListingTile({
  entry, currentUserId, disabled, onLike, onRemove, pendingLike, pendingRemove,
}: {
  entry: CardShowcaseEntry;
  currentUserId: string;
  disabled: boolean;
  onLike: (entry: CardShowcaseEntry) => void;
  onRemove?: (entry: CardShowcaseEntry) => void;
  pendingLike: boolean;
  pendingRemove: boolean;
}) {
  const card = entry.card;
  if (!card) return null;
  const own = entry.is_mine || entry.owner_id === currentUserId;
  return <article className={`showcase-listing${own ? ' is-own' : ''}`} data-testid={`card-showcase-listing-${entry.listing_id}`}>
    <div className="showcase-card-wrap">
      <SpecimenCard
        item={publicSpecimen(card)}
        imageUrl={card.art_url}
        artFit="cover"
        eagerArtwork
        showFinishStamp
        alwaysShowEffects
        effectQuality="grid"
        testId={`card-showcase-art-${entry.listing_id}`}
      />
      {own && <span className="showcase-own-ribbon">Your listing</span>}
    </div>
    <div className="showcase-listing-body">
      <div className="showcase-owner-line">
        <span className="showcase-avatar" aria-hidden="true">{entry.username.slice(0, 1).toUpperCase()}</span>
        <div className="showcase-owner-copy">
          <strong data-testid={`text-showcase-owner-${entry.listing_id}`}>{entry.username}</strong>
          <span data-testid={`text-showcase-listed-${entry.listing_id}`}>Listed {displayDate(entry.listed_at)}</span>
        </div>
        <span className="showcase-rank" title={`${entry.likes_count} total likes`} data-testid={`text-showcase-total-likes-${entry.listing_id}`}><Trophy size={13} />{entry.likes_count.toLocaleString()}</span>
      </div>
      <div className="showcase-like-row">
        <div className="showcase-like-count" data-testid={`text-showcase-likes-${entry.listing_id}`}>
          <strong>{entry.likes_today.toLocaleString()}</strong><span>today</span>
        </div>
        {own && onRemove ? <button className="showcase-remove" type="button" onClick={() => onRemove(entry)} disabled={pendingRemove} data-testid={`button-showcase-remove-${entry.listing_id}`}>
          {pendingRemove ? <LoaderCircle size={15} className="showcase-spin" /> : null}{pendingRemove ? 'Removing' : 'Remove listing'}
        </button> : own ? <span className="showcase-own-status" data-testid={`status-showcase-own-${entry.listing_id}`}>Your card</span> : <button
          className={`showcase-like${entry.liked_by_me ? ' is-liked' : ''}`}
          type="button"
          aria-pressed={entry.liked_by_me}
          aria-label={entry.liked_by_me ? `Already liked ${card.name}` : `Like ${card.name}`}
          disabled={entry.liked_by_me || disabled || pendingLike}
          onClick={() => onLike(entry)}
          data-testid={`button-showcase-like-${entry.listing_id}`}
        >
          <Heart size={16} fill={entry.liked_by_me ? 'currentColor' : 'none'} />
          {entry.liked_by_me ? 'Liked' : pendingLike ? 'Saving' : 'Like'}
        </button>}
      </div>
      <div className="showcase-expiry" data-testid={`text-showcase-expiry-${entry.listing_id}`}><Clock3 size={12} />On display until {displayDate(entry.expires_at)}</div>
    </div>
  </article>;
}

function ShowcaseFeed({ accessToken, pageSize, currentUserId, fullPage, cards, cardsLoading = false, notify, refresh }: {
  accessToken: string;
  pageSize: 10 | 20;
  currentUserId: string;
  fullPage: boolean;
  cards?: CardRecord[];
  cardsLoading?: boolean;
  notify: PageProps['notify'];
  refresh: PageProps['refresh'];
}) {
  const queryClient = useQueryClient();
  const [sort, setSort] = useState<GetCardShowcaseSort>('most_liked');
  const [page, setPage] = useState(1);
  const [selectedCardId, setSelectedCardId] = useState('');
  const [pickerFilters, setPickerFilters] = useState(initialPickerFilters);
  const [pickerPage, setPickerPage] = useState(0);
  const [pickerPageSize, setPickerPageSize] = useState<CardPageSize>(() =>
    window.matchMedia('(min-width: 701px)').matches ? 21 : 20);
  const [randomSeed] = useState(() => Math.floor(Math.random() * 2_147_483_647) + 1);
  const params = useMemo(() => ({
    sort,
    page,
    page_size: pageSize,
    ...(sort === 'random' ? { seed: randomSeed } : {}),
  }), [sort, page, pageSize, randomSeed]);
  const query = useGetCardShowcase(params, {
    query: { queryKey: getGetCardShowcaseQueryKey(params), enabled: Boolean(accessToken) },
    request: requestHeaders(accessToken),
  });
  const createListing = useCreateCardShowcaseListing({ request: requestHeaders(accessToken) });
  const removeListing = useRemoveCardShowcaseListing({ request: requestHeaders(accessToken) });
  const likeListing = useLikeCardShowcaseListing({ request: requestHeaders(accessToken) });
  const data = query.data;
  const myListing = data?.my_listing;
  const selectedCard = cards?.find(card => card.id === selectedCardId);
  const pickerCards = useMemo(() => filterAndSortCollectionCards(
    (cards ?? []).filter(card => card.copies > 0),
    pickerFilters,
  ), [cards, pickerFilters]);
  const pickerPageCount = Math.max(1, Math.ceil(pickerCards.length / pickerPageSize));
  const visiblePickerCards = pickerCards.slice(pickerPage * pickerPageSize, (pickerPage + 1) * pickerPageSize);
  const hasPickerFilters = Boolean(pickerFilters.search) || pickerFilters.element !== 'All'
    || pickerFilters.category !== 'All' || pickerFilters.rarity !== 'All' || pickerFilters.finish !== 'All'
    || pickerFilters.origin !== 'all' || pickerFilters.fusionArt !== 'all';
  const invalidate = () => queryClient.invalidateQueries({ queryKey: getGetCardShowcaseQueryKey() });

  useEffect(() => {
    if (data && page > data.total_pages) setPage(Math.max(1, data.total_pages));
  }, [data?.total_pages, page]);
  useEffect(() => {
    setPickerPage(current => Math.min(current, pickerPageCount - 1));
  }, [pickerPageCount]);

  function updatePickerFilter<K extends keyof CollectionCardFilters>(key: K, value: CollectionCardFilters[K]) {
    setPickerFilters(current => ({ ...current, [key]: value }));
    setPickerPage(0);
  }

  const like = (entry: CardShowcaseEntry) => {
    if (!entry.listing_id || entry.is_mine || entry.owner_id === currentUserId || entry.liked_by_me || likeListing.isPending) return;
    likeListing.mutate({ listingId: entry.listing_id }, {
      onSuccess: (result) => {
        void invalidate();
        void refresh?.();
        if (result.status === 'already_liked') {
          notify?.('You already liked this card. Each listing can be liked once.', 'error');
          return;
        }
        if (result.status === 'liked') {
          notify?.('Like sent. You earned 50 coins, 50 medals, and 50 gems. The card owner earned 100 coins, 100 medals, and 100 gems.', 'success');
        }
      },
      onError: () => notify?.('That like could not be saved. Please try again.', 'error'),
    });
  };

  const create = () => {
    if (!selectedCardId || !data?.can_list || data.my_listing || createListing.isPending) return;
    createListing.mutate({ data: { card_id: selectedCardId, request_id: crypto.randomUUID() } }, {
      onSuccess: (result) => {
        void invalidate();
        if (result.status === 'listed') {
          setSelectedCardId('');
          notify?.('Your card is now on display for seven days.', 'success');
        }
      },
      onError: () => notify?.('Your card could not be listed. Please try again.', 'error'),
    });
  };

  const remove = (listingId: string) => {
    if (!window.confirm('Remove this card from the showcase? Your daily listing limit will remain in effect.')) return;
    removeListing.mutate({ listingId }, {
      onSuccess: () => {
        void invalidate();
        notify?.('Your card has been removed. The daily listing limit still applies.', 'success');
      },
      onError: () => notify?.('The listing could not be removed. Please try again.', 'error'),
    });
  };

  const entries = data?.entries ?? [];
  return <section className={`showcase-section${fullPage ? ' showcase-full' : ' showcase-home'}`} data-testid={fullPage ? 'section-card-showcase-feed' : 'section-card-showcase-preview'}>
    <div className="showcase-heading">
      <div>
        <div className="eyebrow"><Sparkles size={13} /> Community collection</div>
        <h2>{fullPage ? 'Card showcase' : 'A card worth a closer look'}</h2>
        <p>{fullPage ? 'Meet the creatures players are proud to share. A genuine like rewards both sides.' : 'A rotating gallery of player favorites. Every genuine like rewards the people behind the cards.'}</p>
      </div>
      {!fullPage && <Link href="/card-showcase" className="showcase-see-all" data-testid="link-showcase-all">Explore the showcase <ArrowRight size={15} /></Link>}
    </div>

    {fullPage && <div className="showcase-manager">
      <div className="showcase-manager-copy">
        <span className="showcase-manager-kicker">Your display case</span>
        {myListing
          ? <strong>{myListing.card?.name ?? 'Your card'} is on display</strong>
          : <strong>Choose one card to share</strong>}
        <small data-testid="text-my-showcase-listing-summary">{myListing ? `Your listing ends ${displayDate(myListing.expires_at)} · ${myListing.likes_count} likes` : 'One active card at a time · listings last seven days'}</small>
      </div>
      {myListing ? <div className="showcase-manager-active" data-testid="status-my-showcase-listing">
        <Clock3 size={15} /><span>{myListing.card ? `Live until ${displayDate(myListing.expires_at)}` : 'Active listing'}</span>
        <button type="button" className="showcase-remove" onClick={() => remove(myListing.listing_id)} disabled={removeListing.isPending} data-testid="button-showcase-remove-mine">Remove</button>
      </div> : <div className="showcase-list-form">
        <button type="button" className="showcase-list-button" disabled={!selectedCardId || !data?.can_list || createListing.isPending} onClick={create} data-testid="button-showcase-list-card">
          {createListing.isPending ? <LoaderCircle size={15} className="showcase-spin" /> : null}{createListing.isPending ? 'Listing' : 'Put on display'}
        </button>
        {data?.next_listing_at && !data.can_list && <span className="showcase-limit-note" data-testid="text-showcase-next-list">{`Next listing available ${displayDate(data.next_listing_at)}.`}</span>}
        {data?.can_list && !myListing && <span className="showcase-limit-note">One new listing per Eastern calendar day.</span>}
      </div>}
    </div>}

    {fullPage && !myListing && data?.can_list && <section className="showcase-card-picker" aria-labelledby="showcase-card-picker-heading" data-testid="section-showcase-card-picker">
      <div className="showcase-card-picker-heading">
        <div><span className="showcase-manager-kicker">Your Collection</span><h3 id="showcase-card-picker-heading">Choose a card to display</h3></div>
        {selectedCard && <span className="showcase-picker-selected-label">Selected: {selectedCard.nickname || selectedCard.name}</span>}
      </div>
      <div className="toolbar showcase-card-picker-toolbar">
        <label className="showcase-picker-search">
          <Search size={16} aria-hidden="true" />
          <input className="input" value={pickerFilters.search} onChange={event => updatePickerFilter('search', event.target.value)}
            placeholder="Find a creature, ability, or effect…" aria-label="Search showcase cards and abilities" data-testid="input-showcase-card-search" />
        </label>
        <select className="select" value={pickerFilters.element} onChange={event => updatePickerFilter('element', event.target.value)}
          aria-label="Filter showcase cards by biome" data-testid="select-showcase-element-filter">
          {['All', ...pickerElements].map(value => <option key={value}>{value}</option>)}
        </select>
        <select className="select" value={pickerFilters.category} onChange={event => updatePickerFilter('category', event.target.value as CollectionCardFilters['category'])}
          aria-label="Filter showcase cards by card type" data-testid="select-showcase-category-filter">
          {['All', 'Animal', 'Fusion', 'Fakimal'].map(value => <option key={value}>{value}</option>)}
        </select>
        <select className="select" value={pickerFilters.fusionArt} onChange={event => updatePickerFilter('fusionArt', event.target.value as CollectionCardFilters['fusionArt'])}
          aria-label="Filter showcase cards by fusion art source" data-testid="select-showcase-fusion-art-filter">
          <option value="all">All fusion art</option><option value="uploaded">Uploaded art</option>
          <option value="generated">Generated art</option><option value="other">Other / older art</option>
        </select>
        <select className="select" value={pickerFilters.origin} onChange={event => updatePickerFilter('origin', event.target.value as CollectionCardFilters['origin'])}
          aria-label="Filter showcase cards by origin" data-testid="select-showcase-origin-filter">
          <option value="all">All cards</option><option value="custom">Custom cards</option><option value="standard">Standard cards</option>
        </select>
        <select className="select" value={pickerFilters.rarity} onChange={event => updatePickerFilter('rarity', event.target.value)}
          aria-label="Filter showcase cards by rarity" data-testid="select-showcase-rarity-filter">
          <option value="All">All rarities</option>{CARD_RARITIES.map(rarity => <option key={rarity} value={rarity}>{RARITY_LABEL[rarity]}</option>)}
        </select>
        <select className="select" value={pickerFilters.finish} onChange={event => updatePickerFilter('finish', event.target.value)}
          aria-label="Filter showcase cards by finish" data-testid="select-showcase-finish-filter">
          <option value="All">All finishes</option><option value="standard">Standard</option><option value="golden">Golden</option>
          <option value="monochrome">Monochrome</option><option value="graded">Graded only</option>
        </select>
        <select className="select" value={pickerFilters.sort} onChange={event => updatePickerFilter('sort', event.target.value as CollectionCardFilters['sort'])}
          aria-label="Sort showcase cards" data-testid="select-showcase-card-sort">
          <option value="name">Name A–Z</option><option value="ability">Ability: A–Z</option><option value="power">Power: high to low</option>
          <option value="element">Element</option><option value="rarity">Rarity: high to low</option><option value="grade">BFA Grade: high to low</option>
          <option value="newest">Acquired: newest</option><option value="oldest">Acquired: oldest</option>
        </select>
        <CardEffectsToggle />
        <CardPageSizeSelect value={pickerPageSize} onChange={size => { setPickerPageSize(size); setPickerPage(0); }}
          sizes={[20, 21, 30, 40]} testId="select-showcase-picker-page-size-top" />
      </div>
      {cardsLoading ? <div className="card-grid" aria-busy="true" data-testid="loading-showcase-card-picker">
        {Array.from({ length: 6 }, (_, index) => <div className="loading-shimmer" key={index} style={{ height: 300 }} />)}
      </div> : pickerCards.length ? <>
        <p className="row-sub showcase-picker-range" data-testid="text-showcase-card-picker-range">
          Showing {pickerPage * pickerPageSize + 1}–{Math.min((pickerPage + 1) * pickerPageSize, pickerCards.length)} of {pickerCards.length} cards
        </p>
        <div className="card-grid showcase-picker-grid" data-testid="grid-showcase-card-picker">
          {visiblePickerCards.map(card => {
            const selected = card.id === selectedCardId;
            return <div className={`showcase-picker-option${selected ? ' is-selected' : ''}`} key={card.id}>
              <SpecimenCard item={card} artFit="cover" effectQuality="full" onClick={() => setSelectedCardId(card.id)}
                ariaLabel={`Select ${card.name} for your showcase`} className="showcase-picker-specimen"
                testId={`showcase-picker-card-${card.id}`} />
              <button type="button" className="showcase-picker-select" aria-pressed={selected}
                onClick={() => setSelectedCardId(card.id)} data-testid={`button-select-showcase-card-${card.id}`}>
                {selected ? 'Selected for display' : 'Choose this card'}
              </button>
            </div>;
          })}
        </div>
        <nav className="showcase-pagination" aria-label="Collection card pages">
          <button type="button" onClick={() => setPickerPage(value => Math.max(0, value - 1))} disabled={pickerPage === 0}
            data-testid="button-showcase-picker-prev"><ArrowLeft size={15} />Previous</button>
          <span data-testid="text-showcase-picker-page">Page <strong>{pickerPage + 1}</strong> of {pickerPageCount}</span>
          <CardPageSizeSelect value={pickerPageSize} onChange={size => { setPickerPageSize(size); setPickerPage(0); }}
            sizes={[20, 21, 30, 40]} testId="select-showcase-picker-page-size-bottom" />
          <button type="button" onClick={() => setPickerPage(value => Math.min(pickerPageCount - 1, value + 1))}
            disabled={pickerPage + 1 >= pickerPageCount} data-testid="button-showcase-picker-next">Next<ArrowRight size={15} /></button>
        </nav>
      </> : <div className="showcase-state" data-testid="empty-showcase-card-picker">
        <strong>{hasPickerFilters ? 'No cards match these filters.' : 'No owned cards are available to display.'}</strong>
        <span>{hasPickerFilters ? 'Adjust your search or filters to find another card.' : 'Owned cards from your Collection will appear here.'}</span>
      </div>}
    </section>}

    {fullPage && selectedCard && <div className="showcase-selected-preview" data-testid="preview-showcase-selected-card">
      <span>Selected for display</span>
      <SpecimenCard item={selectedCard} artFit="cover" testId={`showcase-selected-${selectedCard.id}`} />
    </div>}

    {fullPage && <div className="showcase-feed-toolbar">
      <div><span className="showcase-toolbar-label">Browse by</span><strong>{sortLabels[sort]}</strong></div>
      <label className="showcase-select-wrap showcase-sort">
        <span className="sr-only">Sort showcase listings</span>
        <select value={sort} onChange={event => { setSort(event.target.value as GetCardShowcaseSort); setPage(1); }} data-testid="select-showcase-sort">
          {Object.entries(sortLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      <span className="showcase-total" data-testid="text-showcase-total">{(data?.total_entries ?? 0).toLocaleString()} active listings</span>
    </div>}

    {query.isLoading ? <div className="showcase-grid" aria-busy="true" data-testid="loading-showcase">
      {Array.from({ length: pageSize === 10 ? 4 : 8 }, (_, index) => <div className="showcase-skeleton" key={index}><div /><i /><b /></div>)}
    </div> : query.isError ? <div className="showcase-state showcase-error" role="alert" data-testid="error-showcase">
      <strong>The showcase is taking a breather.</strong><span>Your cards are safe. Try loading the feed again.</span>
      <button type="button" onClick={() => void query.refetch()} data-testid="button-showcase-retry">Try again</button>
    </div> : entries.length ? <div className="showcase-grid" data-testid="grid-card-showcase">
      {entries.map(entry => <ListingTile key={entry.listing_id} entry={entry} currentUserId={currentUserId}
        disabled={likeListing.isPending || entry.is_mine} pendingLike={likeListing.isPending}
        pendingRemove={removeListing.isPending} onLike={like} onRemove={fullPage ? listing => remove(listing.listing_id) : undefined} />)}
    </div> : <div className="showcase-state" data-testid="empty-card-showcase">
      <span className="showcase-empty-mark"><Sparkles size={20} /></span><strong>The display case is waiting.</strong>
      <span>When players share their creatures, you’ll find them here.</span>
    </div>}

    {fullPage && data && data.total_pages > 1 && <nav className="showcase-pagination" aria-label="Showcase pages">
      <button type="button" onClick={() => setPage(value => Math.max(1, value - 1))} disabled={page <= 1 || query.isFetching} data-testid="button-showcase-prev"><ArrowLeft size={15} />Previous</button>
      <span data-testid="text-showcase-page">Page <strong>{data.page}</strong> of {data.total_pages}</span>
      <button type="button" onClick={() => setPage(value => Math.min(data.total_pages, value + 1))} disabled={page >= data.total_pages || query.isFetching} data-testid="button-showcase-next">Next<ArrowRight size={15} /></button>
    </nav>}
    {!fullPage && entries.length > 0 && <div className="showcase-preview-foot"><span>Top 10 · sorted by most liked</span><Link href="/card-showcase" data-testid="link-showcase-more">See every card <ArrowRight size={14} /></Link></div>}
  </section>;
}

export function CardShowcaseHomePreview({ accessToken, currentUserId, notify, refresh }: ShowcaseProps) {
  return <ShowcaseFeed accessToken={accessToken} currentUserId={currentUserId} notify={notify} refresh={refresh} pageSize={10} fullPage={false} />;
}

export function CardShowcasePageView({ accessToken, currentUserId, cards, notify, refresh }: PageProps) {
  return <ShowcaseFeed accessToken={accessToken} currentUserId={currentUserId} pageSize={20} fullPage cards={cards} notify={notify} refresh={refresh} />;
}
