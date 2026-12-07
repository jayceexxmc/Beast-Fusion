type ArtBucket = "card-art" | "catalog-art" | "discovery-art";
export type ArtTarget = { bucket: ArtBucket; path: string };
type Rpc = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
type ProjectedCard = {
  cardId: string;
  ownerId: string;
  abilityId: string;
  revealed?: boolean;
  autotomySourceInstanceId?: string;
  [key: string]: unknown;
};
type ProjectedState = {
  self: {
    hand: Array<ProjectedCard | undefined>;
    match_deck?: Array<ProjectedCard | undefined>;
    [key: string]: unknown;
  };
  board: ProjectedCard[];
  destroyed?: ProjectedCard[];
  resolution_steps?: Array<{
    self_hand: Array<ProjectedCard | undefined>;
    board: ProjectedCard[];
    focus_card?: ProjectedCard | null;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};
type AppearanceRow = {
  card_id: string;
  owner_id: string;
  name: string;
  category: string;
  rarity: string;
  element: string;
  secondary_element: string | null;
  tertiary_element: string | null;
  power: number;
  crop_x: number | null;
  crop_y: number | null;
  crop_zoom: number | null;
  is_golden: boolean;
  is_monochrome: boolean;
  is_custom_card: boolean;
  species: string | null;
  scientific_name: string | null;
  art_seed: number | null;
  variant_id: string | null;
  variant_label: string | null;
  cosmetics: Record<string, string>;
  art_path: string | null;
  fallback_art_path: string | null;
  fakimal_still_art_path?: string | null;
  fakimal_animated_art_path?: string | null;
};

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ART_CACHE_MS = 45_000;
const APPEARANCE_CACHE_MS = 2_000;
const signedArt = new Map<string, { url: string; until: number }>();
const pendingArt = new Map<string, Promise<string | null>>();
const appearanceCache = new Map<string, { rows: AppearanceRow[]; until: number }>();
const pendingAppearance = new Map<string, Promise<AppearanceRow[]>>();

export function visibleComplexCardIds(userId: string, state: ProjectedState): string[] {
  const visible = new Set<string>();
  for (const card of state.self.hand ?? []) {
    if (card && UUID.test(card.cardId)) visible.add(card.cardId);
  }
  for (const card of state.self.match_deck ?? []) {
    if (card && UUID.test(card.cardId)) visible.add(card.cardId);
  }
  for (const card of state.board ?? []) {
    const isOwn = card.ownerId === userId;
    if (
      UUID.test(card.cardId)
      && (isOwn || card.revealed === true)
    ) visible.add(card.cardId);
  }
  for (const card of state.destroyed ?? []) {
    const isOwn = card.ownerId === userId;
    if (
      UUID.test(card.cardId)
      && (isOwn || card.revealed === true)
    ) visible.add(card.cardId);
  }
  for (const step of state.resolution_steps ?? []) {
    for (const card of step.self_hand ?? []) {
      if (card && UUID.test(card.cardId)) visible.add(card.cardId);
    }
    for (const card of [...(step.board ?? []), ...(step.focus_card ? [step.focus_card] : [])]) {
      const isOwn = card.ownerId === userId;
      if (UUID.test(card.cardId) && (isOwn || card.revealed === true)) visible.add(card.cardId);
    }
  }
  return [...visible].sort();
}

export function complexArtTarget(path: string | null | undefined, ownerId: string): ArtTarget | null {
  if (!path || path.length > 1500) return null;
  let bucket: ArtBucket = "card-art";
  let objectPath = path;
  if (path.startsWith("shared:")) {
    bucket = "catalog-art";
    objectPath = path.slice("shared:".length);
  } else if (path.startsWith("discovery:")) {
    bucket = "discovery-art";
    objectPath = path.slice("discovery:".length);
  }
  const segments = objectPath.split("/");
  if (
    !objectPath
    || objectPath.startsWith("/")
    || segments.some((segment) => !segment || segment === "." || segment === "..")
    || (bucket === "card-art" && (!UUID.test(ownerId) || segments[0]?.toLowerCase() !== ownerId.toLowerCase()))
    || (bucket === "discovery-art" && (!UUID.test(ownerId) || segments[0]?.toLowerCase() !== ownerId.toLowerCase()))
  ) return null;
  return { bucket, path: objectPath };
}

export function complexArtCandidates(
  paths: Array<string | null | undefined>,
  ownerId: string,
): Array<{ sourcePath: string; target: ArtTarget }> {
  const seen = new Set<string>();
  return paths.flatMap((sourcePath) => {
    if (!sourcePath || seen.has(sourcePath)) return [];
    seen.add(sourcePath);
    const target = complexArtTarget(sourcePath, ownerId);
    return target ? [{ sourcePath, target }] : [];
  });
}

async function signComplexArt(target: ArtTarget): Promise<string | null> {
  const cacheKey = `${target.bucket}:${target.path}`;
  const hit = signedArt.get(cacheKey);
  if (hit && hit.until > Date.now()) return hit.url;
  const existing = pendingArt.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    const base = process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return null;
    try {
      const encoded = target.path.split("/").map(encodeURIComponent).join("/");
      const response = await fetch(`${base}/storage/v1/object/sign/${target.bucket}/${encoded}`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expiresIn: 3600 }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return null;
      const body = await response.json() as { signedURL?: string };
      if (!body.signedURL?.startsWith(`/object/sign/${target.bucket}/`)) return null;
      const url = new URL(`/storage/v1${body.signedURL}`, base).href;
      if (signedArt.size >= 500) signedArt.delete(signedArt.keys().next().value!);
      signedArt.set(cacheKey, { url, until: Date.now() + ART_CACHE_MS });
      return url;
    } catch {
      return null;
    }
  })();
  pendingArt.set(cacheKey, job);
  try { return await job; } finally { pendingArt.delete(cacheKey); }
}

async function loadAppearanceRows(rpc: Rpc, userId: string, matchId: string, cardIds: string[]) {
  const cacheKey = `${userId}:${matchId}:${cardIds.join(",")}`;
  const hit = appearanceCache.get(cacheKey);
  if (hit && hit.until > Date.now()) return hit.rows;
  const existing = pendingAppearance.get(cacheKey);
  if (existing) return existing;
  const job = rpc<AppearanceRow[]>("bf_complex_match_visible_appearances", {
    p_user: userId,
    p_match: matchId,
    p_card_ids: cardIds,
  }).then((rows) => {
    const value = Array.isArray(rows) ? rows : [];
    if (appearanceCache.size >= 100) appearanceCache.delete(appearanceCache.keys().next().value!);
    appearanceCache.set(cacheKey, { rows: value, until: Date.now() + APPEARANCE_CACHE_MS });
    return value;
  });
  pendingAppearance.set(cacheKey, job);
  try { return await job; } finally { pendingAppearance.delete(cacheKey); }
}

export async function addComplexCardAppearances<T extends ProjectedState>(
  userId: string,
  matchId: string,
  state: T,
  rpc: Rpc,
): Promise<T> {
  const cardIds = visibleComplexCardIds(userId, state);
  if (!cardIds.length) return state;

  const rows = await loadAppearanceRows(rpc, userId, matchId, cardIds);
  const appearances = new Map(await Promise.all(rows.map(async (row) => {
    let imageUrl: string | null = null;
    let imagePath = row.art_path;
    const signFakimalPath = async (path: string | null | undefined) => {
      if (!path) return null;
      const target = complexArtTarget(path, row.owner_id);
      return target ? signComplexArt(target) : null;
    };
    const [fakimalStillArtUrl, fakimalAnimatedArtUrl] = await Promise.all([
      signFakimalPath(row.fakimal_still_art_path),
      signFakimalPath(row.fakimal_animated_art_path),
    ]);
    for (const candidate of complexArtCandidates([row.art_path, row.fallback_art_path], row.owner_id)) {
      imageUrl = await signComplexArt(candidate.target);
      if (imageUrl) {
        imagePath = candidate.sourcePath;
        break;
      }
    }
    return [row.card_id, {
      id: row.card_id,
      owner_id: row.owner_id,
      name: row.name,
      category: row.category,
      rarity: row.rarity,
      element: row.element,
      secondary_element: row.secondary_element,
      tertiary_element: row.tertiary_element,
      power: row.power,
      crop_x: row.crop_x,
      crop_y: row.crop_y,
      crop_zoom: row.crop_zoom,
      is_golden: row.is_golden,
      is_monochrome: row.is_monochrome,
      is_custom_card: row.is_custom_card,
      species: row.species,
      scientific_name: row.scientific_name,
      art_seed: row.art_seed,
      variant_id: row.variant_id,
      variant_label: row.variant_label,
      cosmetics: row.cosmetics ?? {},
      image_path: imagePath,
      image_url: imageUrl,
      fakimal_still_art_path: row.fakimal_still_art_path ?? null,
      fakimal_still_art_url: fakimalStillArtUrl,
      fakimal_animated_art_path: row.fakimal_animated_art_path ?? null,
      fakimal_animated_art_url: fakimalAnimatedArtUrl,
    }] as const;
  })));

  const sourceCardIdByInstance = new Map<string, string>();
  const projectedCards = [
    ...state.self.hand,
    ...(state.self.match_deck ?? []),
    ...state.board,
    ...(state.destroyed ?? []),
    ...(state.resolution_steps ?? []).flatMap((step) => [
      ...step.self_hand,
      ...step.board,
      ...(step.focus_card ? [step.focus_card] : []),
    ]),
  ];
  for (const card of projectedCards) {
    if (card && typeof card.instanceId === "string" && typeof card.cardId === "string") {
      sourceCardIdByInstance.set(card.instanceId, card.cardId);
    }
  }

  const attach = (card: ProjectedCard | undefined) => {
    if (!card) return card;
    const sourceCardId = card.cardId === "autotomy-token" && card.autotomySourceInstanceId
      ? sourceCardIdByInstance.get(card.autotomySourceInstanceId)
      : undefined;
    const appearance = appearances.get(card.cardId)
      ?? (sourceCardId ? appearances.get(sourceCardId) : undefined)
      ?? card.appearance as Record<string, unknown> | undefined;
    const shouldRefreshAnimalName = card.category === "Animal"
      && typeof appearance?.name === "string"
      && appearance.name.trim().length > 0;
    return appearance ? {
      ...card,
      ...(shouldRefreshAnimalName ? { name: appearance.name } : {}),
      appearance,
    } : card;
  };
  return {
    ...state,
    self: {
      ...state.self,
      hand: state.self.hand.map(attach),
      ...(state.self.match_deck ? { match_deck: state.self.match_deck.map(attach) } : {}),
    },
    board: state.board.map(attach),
    ...(state.destroyed ? { destroyed: state.destroyed.map(attach) } : {}),
    ...(state.resolution_steps ? {
      resolution_steps: state.resolution_steps.map((step) => ({
        ...step,
        self_hand: step.self_hand.map(attach),
        board: step.board.map(attach),
        ...(step.focus_card ? { focus_card: attach(step.focus_card) } : {}),
      })),
    } : {}),
  } as T;
}
