export type CrateFinishKind = 'golden' | 'monochrome';

export type CrateFinishCardReveal = {
  revealKey: string;
  cardId: string;
  finish: CrateFinishKind;
  name: string;
};

export type CrateFinishDialogStart = {
  batchId: string;
  cardIds: string[];
};

export type CrateFinishDialogEnd = {
  batchId: string;
  unrevealedCardIds: string[];
};

export const CRATE_FINISH_DIALOG_START = 'bf:crate-finish-dialog-start';
export const CRATE_FINISH_CARD_REVEALED = 'bf:crate-finish-card-revealed';
export const CRATE_FINISH_DIALOG_END = 'bf:crate-finish-dialog-end';

function emit<T>(name: string, detail: T) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function beginCrateFinishDialog(detail: CrateFinishDialogStart) {
  emit(CRATE_FINISH_DIALOG_START, detail);
}

export function revealCrateFinishCard(batchId: string, card: CrateFinishCardReveal) {
  emit(CRATE_FINISH_CARD_REVEALED, { batchId, card });
}

export function endCrateFinishDialog(detail: CrateFinishDialogEnd) {
  emit(CRATE_FINISH_DIALOG_END, detail);
}
