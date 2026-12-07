import { requireDb, CATALOG_ART_BUCKET, type CardRecord, type ElementType, type Rarity } from './beast-db';
import { adminSetArt, invalidateAdminCatalog, uploadSharedArt, validateArt, discardFreshUpload } from './admin-db';
import type { FusionElements } from './fusion-elements';
import type { VariantArtworkGenerationRequest, VariantArtworkGenerationResponse } from '@workspace/api-client-react';
import { VariantArtworkGenerationError } from './variant-art-error';
import { catalogMemoryRpc } from './catalog-memory-api';

export type ArtStatus = 'pending' | 'approved' | 'revision' | 'superseded' | 'withdrawn';
export type DiscoverySubmission = {
  id: string; request_id?: string; identity: string; kind: 'fusion' | 'variant'; name: string;
  user_id: string; username: string; image_path: string; status: ArtStatus;
  note: string | null; created_at: string; reviewed_at: string | null;
  published_path: string | null; private_visible: boolean;
  fusion_traits?: { element: ElementType; secondary_element?: ElementType | null; tertiary_element?: ElementType | null };
  fusion_ingredients?: { name: string; element?: ElementType; secondary_element?: ElementType | null; tertiary_element?: ElementType | null }[];
  fusion_available_elements?: ElementType[];
};
export type CardVariant = {
  art_uploaded_at?: string | null;
  exclusive?: boolean;
  beastdoku_reward?: boolean;
  solo_raid_den_enemy?: boolean;
  raid_event_id?: string | null;
  room_raid_template_id?: string | null;
  ranked_prize?: boolean;
  id: string; parent_identity: string | null; label: string; image_path: string | null;
  active: boolean; parent_name: string; founder_username: string | null;
  discovered_at: string | null; owned: boolean; owned_quantity?: number; can_submit?: boolean; standalone?: boolean;
  standalone_stats?: VariantCardStats | null; effective_stats?: VariantCardStats | null;
};
export type VariantCardStats = {
  element: ElementType; secondary_element?: ElementType | null; tertiary_element?: ElementType | null;
  power: number; rarity: Rarity; category?: 'Animal' | 'Fusion'; recipe?: unknown;
  complex_ability_id?: string | null;
};
export type DiscoveryArtState = {
  variants: CardVariant[]; equips: { card_id: string; variant_id: string }[];
  submissions: DiscoverySubmission[]; eligible_fusions: {
    identity: string;
    name: string;
    community_contributor?: boolean;
    ingredients?: { identity?: string; name: string }[];
  }[];
  standalone_cards?: boolean;
};
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const writingCatalog = name === 'bf_admin_variant' ||
    name === 'bf_review_fusion_art' || name === 'bf_review_discovery_art';
  if (writingCatalog) invalidateAdminCatalog();
  try {
    const { data, error } = await requireDb().rpc(name, args);
    if (error) throw new Error(error.message);
    return data as T;
  } finally {
    if (writingCatalog) invalidateAdminCatalog();
  }
}
export const discoveryArtState = () => rpc<DiscoveryArtState>('bf_discovery_art_state');
export const variantCatalog = async (parent: string | null = null, search = '', page = 0,
  pageSize?: 20 | 30 | 40, all = false) => {
  const result = await catalogMemoryRpc('bf_variant_catalog', {
    p_parent: parent, p_search: search, p_page: page, p_page_size: pageSize, p_all: all,
  });
  if (result.error) throw new Error(result.error.message);
  return result.data as { entries: CardVariant[]; total: number; standalone_cards?: boolean };
};
export const equipVariant = (cardId: string, variantId: string | null) =>
  rpc('bf_equip_variant', { p_card: cardId, p_variant: variantId });
export const hidePrivateDiscoveryArt = (identity: string) =>
  rpc('bf_hide_discovery_art', { p_identity: identity });
export const adminArtQueue = (status = 'pending', page = 0) =>
  rpc<{ entries: DiscoverySubmission[]; total: number; pending: number }>('bf_admin_art_queue', { p_status: status, p_page: page });
export const adminVariant = (action: 'create' | 'update', payload: {
  parent_identity?: string | null; standalone?: boolean; standalone_stats?: VariantCardStats | null;
  label?: string; id?: string; active?: boolean; exclusive?: boolean; beastdoku_reward?: boolean;
  solo_raid_den_enemy?: boolean;
  image_path?: string | null; request_id?: string;
}) =>
  rpc<CardVariant>('bf_admin_variant', { p_action: action, p_payload: payload });

export async function adminGenerateVariantArt(parentIdentity: string, prompt: string): Promise<File> {
  const { data, error } = await requireDb().auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again before generating variant artwork.');
  const requestBody: VariantArtworkGenerationRequest = { parent_identity: parentIdentity, prompt };
  const response = await fetch('/api/beast/admin/variant-art/generate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new VariantArtworkGenerationError(payload?.error || `Variant artwork generation failed (${response.status}).`);
  }
  const payload = await response.json() as Partial<VariantArtworkGenerationResponse>;
  if (payload.content_type !== 'image/webp' || typeof payload.image_base64 !== 'string' || !payload.image_base64) {
    throw new Error('Cloudflare returned an invalid variant image.');
  }
  const binary = atob(payload.image_base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new File([bytes], 'generated-variant.webp', { type: 'image/webp' });
}

export type DiscoveryArtSubmitResult =
  | { kind: 'published'; identity: string }
  | { kind: 'pending'; submission: DiscoverySubmission };

/** Rasterize a square crop. Only safe PNG pixels, never user SVG markup, are stored. */
export async function cropDiscoveryArt(file: File, x = 50, y = 50): Promise<File> {
  const problem = validateArt(file); if (problem) throw new Error(problem);
  const source = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = source;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = Math.min(1024, side);
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Image cropping is unavailable.');
    ctx.drawImage(image, (image.naturalWidth - side) * x / 100, (image.naturalHeight - side) * y / 100, side, side, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Could not crop image')), 'image/png'));
    return new File([blob], 'discovery.png', { type: 'image/png' });
  } finally { URL.revokeObjectURL(source); }
}
export async function submitDiscoveryArt(identity: string, file: File, requestId = crypto.randomUUID()): Promise<DiscoveryArtSubmitResult> {
  const problem = validateArt(file); if (problem) throw new Error(problem);
  const db = requireDb(), { data: { user } } = await db.auth.getUser();
  if (!user) throw new Error('Sign in to submit artwork.');
  const admin = await rpc<{ admin?: boolean } | null>('bf_admin_status');
  if (admin?.admin) {
    const publicPath = await uploadSharedArt(file);
    try {
      if (identity.startsWith('variant:')) {
        const id = identity.slice('variant:'.length);
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('This variant identity is invalid.');
        await adminVariant('update', { id, image_path: publicPath });
      } else {
        await adminSetArt(identity, publicPath);
      }
      return { kind: 'published', identity };
    } catch (error) {
      // The publication RPC may have committed before a network error reached
      // the browser. Keep the object so a committed catalog path cannot break.
      throw error;
    }
  }
  const existing = (await discoveryArtState()).submissions.find(s => s.request_id === requestId);
  if (existing) {
    if (existing.identity !== identity) throw new Error('Upload request already used for another card.');
    return { kind: 'pending', submission: existing };
  }
  const path = `${user.id}/${crypto.randomUUID()}.${file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png'}`;
  const { error } = await db.storage.from('discovery-art').upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw error;
  try {
    const submission = await rpc<DiscoverySubmission>('bf_submit_discovery_art', { p_identity: identity, p_path: path, p_request: requestId });
    return { kind: 'pending', submission };
  }
  catch (e) {
    // Do not delete on an ambiguous response: a committed submission may reference it.
    // Storage RLS permits cleanup only when this fresh object is unreferenced.
    await db.storage.from('discovery-art').remove([path]);
    try {
      const committed = (await discoveryArtState()).submissions.find(s => s.request_id === requestId && s.identity === identity);
      if (committed) return { kind: 'pending', submission: committed };
    } catch { /* Preserve the original error when connectivity is still unavailable. */ }
    throw e;
  }
}
export async function reviewDiscoveryArt(submission: DiscoverySubmission, decision: 'approve' | 'revision', note = '', elements?: FusionElements) {
  let published: string | null = null;
  const db = requireDb();
  if (decision === 'approve') {
    const { data, error } = await db.storage.from('discovery-art').download(submission.image_path);
    if (error || !data) throw error || new Error('Submitted image unavailable');
    const { data: { user } } = await db.auth.getUser(); if (!user) throw new Error('Sign in required');
    published = `${user.id}/${crypto.randomUUID()}.png`;
    const upload = await db.storage.from(CATALOG_ART_BUCKET).upload(published, data, { contentType: data.type || 'image/png', cacheControl: '86400', upsert: false });
    if (upload.error) throw upload.error;
  }
  try {
    const result = await rpc<{ submission: DiscoverySubmission; already_applied: boolean }>(
      elements && submission.kind === 'fusion' && decision === 'approve' ? 'bf_review_fusion_art' : 'bf_review_discovery_art',
      elements && submission.kind === 'fusion' && decision === 'approve'
        ? { p_id: submission.id, p_note: note, p_published_path: published, p_elements: {
          element: elements.element, secondary_element: elements.secondaryElement || null, tertiary_element: elements.tertiaryElement || null,
        } }
        : { p_id: submission.id, p_decision: decision, p_note: note, p_published_path: published });
    if (published && result.submission.published_path !== published) await discardFreshUpload(published);
    return result;
  } catch (e) { if (published) await discardFreshUpload(published); throw e; }
}
/** Private overlays are added only to the owner's collection, never server snapshots. */
export function withDiscoveryAppearance(cards: CardRecord[], state: DiscoveryArtState): CardRecord[] {
  return cards.map(c => {
    const eq = state.equips.find(x => x.card_id === c.id);
    const v = eq && state.variants.find(x => x.id === eq.variant_id);
    const identity = v ? `variant:${v.id}` : c.discovery_identity;
    const s = state.submissions.find(x => x.identity === identity && x.private_visible
      && (x.status === 'pending' || x.status === 'revision'));
    return { ...c, ...(v ? { name: `${c.name} · ${v.label}`, variant_id: v.id, variant_label: v.label,
      ...(v.ranked_prize ? { rarity: 'mythical' as const, secondary_element: (['Air','Water','Earth'] as const).find(e => e !== c.element)!, tertiary_element: (['Air','Water','Earth'] as const).filter(e => e !== c.element)[1] } : {}),
      ...(v.image_path ? { image_path: null, shared_image_path: v.image_path, crop_x: 50, crop_y: 50 } : {}) } : {}),
      ...(s ? { discovery_private_image_path: s.image_path, discovery_art_status: s.status, crop_x: 50, crop_y: 50 } : {}) };
  });
}
