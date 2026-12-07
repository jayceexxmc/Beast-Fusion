import { requireDb } from './beast-db';
import bibleReadingPreview from '@/assets/bible-reading-preview.webp';
import battleComplexPreview from '@/assets/battle-complex-preview.webp';
import battleSimplePreview from '@/assets/battle-simple-preview.webp';
import cardCollectionPreviewPoster from '@/assets/card-collection-preview.webp';
import cardCollectionPreviewVideo from '@/assets/card-collection-preview.mp4';
import careDenDecathlonPreview from '@/assets/care-den-decathlon-preview.webp';
import careDenTrainingPreview from '@/assets/care-den-training-preview.webp';
import fusionPossibilitiesPreview from '@/assets/fusion-possibilities-preview.webp';
import minigameBlackjackPreview from '@/assets/minigame-blackjack-preview.webp';
import minigamePegglePreview from '@/assets/minigame-peggle-preview.webp';
import authCustomizeFinish from '@/assets/auth-customize-finish.webp';
import authCustomizePreview from '@/assets/auth-customize-preview.webp';
import authCustomizeWaveBorder from '@/assets/auth-customize-wave-border.webp';
import packsRevealPreview from '@/assets/packs-reveal-preview.webp';
import packsShopPreview from '@/assets/packs-shop-preview.webp';
import trophyCollectionPreview from '@/assets/trophy-collection-preview.webp';
import trophyMachineFeaturePreview from '@/assets/auth-trophy-machine-feature.webp';

export type LoginFeatureMediaKind = 'image' | 'video';
export type LoginFeatureMedia = {
  kind: LoginFeatureMediaKind;
  path: string;
  alt: string;
  poster_path?: string | null;
  id?: string;
};
export type LoginFeature = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  media: LoginFeatureMedia[];
  sort_order: number;
  active: boolean;
};

const LOGIN_FEATURE_BUCKET = 'login-features';
const BUILTIN_MEDIA: Record<string, string> = {
  'care-den-training': careDenTrainingPreview,
  'care-den-decathlon': careDenDecathlonPreview,
  'card-collection-video': cardCollectionPreviewVideo,
  'card-collection-poster': cardCollectionPreviewPoster,
  'auth-customize-wave-border': authCustomizeWaveBorder,
  'auth-customize-preview': authCustomizePreview,
  'auth-customize-finish': authCustomizeFinish,
  'fusion-possibilities': fusionPossibilitiesPreview,
  'battle-simple': battleSimplePreview,
  'battle-complex': battleComplexPreview,
  'minigame-blackjack': minigameBlackjackPreview,
  'minigame-peggle': minigamePegglePreview,
  'packs-shop': packsShopPreview,
  'packs-reveal': packsRevealPreview,
  'trophy-collection': trophyCollectionPreview,
  'trophy-machine': trophyMachineFeaturePreview,
  'bible-reading': bibleReadingPreview,
};

export function loginFeatureMediaUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (path.startsWith('builtin:')) return BUILTIN_MEDIA[path.slice('builtin:'.length)] ?? '';
  return requireDb().storage.from(LOGIN_FEATURE_BUCKET).getPublicUrl(path).data.publicUrl;
}

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function loadLoginFeatures(): Promise<LoginFeature[]> {
  const result = await call<LoginFeature[]>('bf_login_feature_public_list');
  if (!Array.isArray(result)) throw new Error('Login features could not be loaded.');
  return result;
}

export async function loadAdminLoginFeatures(): Promise<LoginFeature[]> {
  const result = await call<LoginFeature[]>('bf_admin_login_feature_list');
  if (!Array.isArray(result)) throw new Error('The login feature list could not be loaded.');
  return result;
}

export async function saveAdminLoginFeature(feature: LoginFeature): Promise<LoginFeature> {
  return call<LoginFeature>('bf_admin_login_feature_save', {
    p_id: feature.id,
    p_payload: {
      eyebrow: feature.eyebrow,
      title: feature.title,
      description: feature.description,
      media: feature.media.map(({ id: _id, ...media }) => media),
      sort_order: feature.sort_order,
      active: feature.active,
    },
  });
}

export async function reorderAdminLoginFeatures(ids: string[]): Promise<void> {
  await call<{ ok: boolean }>('bf_admin_login_feature_reorder', { p_ids: ids });
}

export async function uploadLoginFeatureMedia(file: File, userId: string, mediaId: string): Promise<string> {
  const isImage = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
  const isVideo = file.type === 'video/mp4';
  if (!isImage && !isVideo) throw new Error('Use a PNG, JPEG, or WebP image, or an MP4 recording.');
  if (file.size < 1 || file.size > 20 * 1024 * 1024) {
    throw new Error('Feature images and recordings must be 20 MB or smaller.');
  }
  const extension = isVideo ? 'mp4' : file.type === 'image/jpeg' ? 'jpg' : file.type.slice('image/'.length);
  const path = `${userId}/${mediaId}.${extension}`;
  const { error } = await requireDb().storage.from(LOGIN_FEATURE_BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: '86400',
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return path;
}
