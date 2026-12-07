import { requireDb } from './beast-db';
import type { BfaArtCrop } from './bfa-art-crop';

export type BfaProfileCard = {
  id: string;
  name: string;
  species?: string | null;
  art_seed?: number | null;
  element: string;
  secondary_element?: string | null;
  category: string;
  shared_image_path: string;
  crop_x?: number | null;
  crop_y?: number | null;
};

export type BfaProfileShowcaseEntry = {
  grade_copy_id: string;
  grade: number;
  card: BfaProfileCard;
  crop: BfaArtCrop | null;
};

export type BfaProfileShowcaseState = { grade_copy_ids: string[] };

function parseState(value: unknown): BfaProfileShowcaseState {
  const result = value as Partial<BfaProfileShowcaseState> | null;
  if (!result || !Array.isArray(result.grade_copy_ids)
    || result.grade_copy_ids.length > 5
    || result.grade_copy_ids.some(id => typeof id !== 'string')) {
    throw new Error('Your BFA showcase could not be confirmed. Please retry.');
  }
  return { grade_copy_ids: result.grade_copy_ids };
}

export async function loadBfaProfileShowcase(): Promise<BfaProfileShowcaseState> {
  const { data, error } = await requireDb().rpc('bf_profile_bfa_showcase_state');
  if (error) throw new Error(error.message);
  return parseState(data);
}

export async function saveBfaProfileShowcase(gradeCopyIds: string[]): Promise<BfaProfileShowcaseState> {
  const { data, error } = await requireDb().rpc('bf_profile_bfa_showcase_save', {
    p_grade_copy_ids: gradeCopyIds,
  });
  if (error) throw new Error(error.message);
  return parseState(data);
}
