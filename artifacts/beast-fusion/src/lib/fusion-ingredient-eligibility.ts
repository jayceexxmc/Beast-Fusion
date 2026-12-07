import type { CardRecord } from './beast-db';
import type { FusionDraft } from './fusion-draft';

export type FusionIngredientCandidate = Pick<
  CardRecord,
  'category' | 'copies' | 'graded_copies' | 'variant_id' | 'standalone_variant_id' | 'is_golden' | 'is_monochrome'
>;

export function isEligibleFusionIngredient(card: FusionIngredientCandidate): boolean {
  const ungradedCopies = (card.copies ?? 1) - (card.graded_copies?.length ?? 0);
  return card.category === 'Animal'
    && ungradedCopies >= 2
    && !card.variant_id
    && !card.standalone_variant_id
    && !card.is_golden
    && !card.is_monochrome;
}

export function recoverFusionDraftIngredients(
  draft: FusionDraft,
  eligibleIds: ReadonlySet<string>,
): {
  draft: FusionDraft;
  removedIneligibleSelection: boolean;
  clearedUnsubmittedPending: boolean;
  pendingNeedsSafeReplay: boolean;
} {
  const keepSelection = (id: string) => !id || eligibleIds.has(id);
  const first = keepSelection(draft.first) ? draft.first : '';
  const second = keepSelection(draft.second) ? draft.second : '';
  const third = keepSelection(draft.third) ? draft.third : '';
  const removedIneligibleSelection = first !== draft.first || second !== draft.second || third !== draft.third;

  const pendingParents = draft.pending?.input.parents ?? [];
  const pendingHasIneligibleParent = pendingParents.some(parentId => !eligibleIds.has(parentId))
    || new Set(pendingParents).size !== pendingParents.length;
  const clearedUnsubmittedPending = pendingHasIneligibleParent && draft.pending?.submitted !== true;
  const pendingNeedsSafeReplay = pendingHasIneligibleParent && draft.pending?.submitted === true;
  const discardedPending = clearedUnsubmittedPending ? draft.pending : null;
  const preservedFile = discardedPending?.file ?? null;

  return {
    draft: {
      ...draft,
      first,
      second,
      third,
      artFile: draft.artFile ?? preservedFile,
      artFileName: draft.artFileName ?? discardedPending?.fileName ?? null,
      artFileType: draft.artFileType ?? discardedPending?.fileType ?? null,
      pending: clearedUnsubmittedPending ? null : draft.pending,
    },
    removedIneligibleSelection,
    clearedUnsubmittedPending,
    pendingNeedsSafeReplay,
  };
}
