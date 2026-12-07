import type { CosmeticKind } from './cosmetics-db';

type CardFinish = {
  is_golden?: boolean | null;
  is_monochrome?: boolean | null;
} | null | undefined;

export function canEquipCosmeticOnCard(kind: CosmeticKind, card: CardFinish) {
  return kind !== 'footer_color' || !(card?.is_golden || card?.is_monochrome);
}
