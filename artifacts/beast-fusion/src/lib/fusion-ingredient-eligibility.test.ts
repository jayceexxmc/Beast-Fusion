import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isEligibleFusionIngredient,
  recoverFusionDraftIngredients,
  type FusionIngredientCandidate,
} from './fusion-ingredient-eligibility';
import type { FusionDraft } from './fusion-draft';

const animal: FusionIngredientCandidate = {
  category: 'Animal',
  copies: 2,
  graded_copies: [],
  variant_id: undefined,
  standalone_variant_id: null,
  is_golden: false,
  is_monochrome: false,
};

const draft = (overrides: Partial<FusionDraft> = {}): FusionDraft => ({
  first: 'animal-a',
  second: 'animal-b',
  third: '',
  name: 'Saved draft',
  fusedElement: 'Air',
  secondElement: '',
  power: 4,
  artFile: null,
  artFileName: null,
  artFileType: null,
  pending: null,
  ...overrides,
});

test('only regular Animals with two ungraded copies are eligible', () => {
  assert.equal(isEligibleFusionIngredient(animal), true);
  assert.equal(isEligibleFusionIngredient({ ...animal, category: 'Fusion' }), false);
  assert.equal(isEligibleFusionIngredient({ ...animal, copies: 3, graded_copies: [{ id: 'grade-1' } as never, { id: 'grade-2' } as never] }), false);
  assert.equal(isEligibleFusionIngredient({ ...animal, variant_id: 'variant-1' }), false);
  assert.equal(isEligibleFusionIngredient({ ...animal, standalone_variant_id: 'standalone-1' }), false);
  assert.equal(isEligibleFusionIngredient({ ...animal, is_golden: true }), false);
  assert.equal(isEligibleFusionIngredient({ ...animal, is_monochrome: true }), false);
});

test('stale selections and unsubmitted requests are cleared while preserving draft art', () => {
  const file = new Blob(['player art'], { type: 'image/png' });
  const saved = draft({
    first: 'fusion-card',
    second: 'animal-b',
    artFile: null,
    pending: {
      input: {
        name: 'Saved draft',
        element: 'Air',
        secondaryElement: null,
        power: 4,
        parents: ['fusion-card', 'animal-b'],
        imagePath: 'user/fusions/pending.png',
        confirmedDuplicate: false,
        requestId: 'request-1',
        complexAbilityId: 'herd',
      },
      file,
      fileName: 'player-art.png',
      fileType: 'image/png',
      uploaded: false,
      submitted: false,
    },
  });

  const recovered = recoverFusionDraftIngredients(saved, new Set(['animal-a', 'animal-b']));

  assert.equal(recovered.draft.first, '');
  assert.equal(recovered.draft.second, 'animal-b');
  assert.equal(recovered.draft.pending, null);
  assert.equal(recovered.draft.artFile, file);
  assert.equal(recovered.draft.artFileName, 'player-art.png');
  assert.equal(recovered.removedIneligibleSelection, true);
  assert.equal(recovered.clearedUnsubmittedPending, true);
  assert.equal(recovered.pendingNeedsSafeReplay, false);
});

test('submitted stale requests are retained for idempotent recovery', () => {
  const pending = {
    input: {
      name: 'Saved draft',
      element: 'Air',
      secondaryElement: null,
      power: 4,
      parents: ['fusion-card', 'animal-b'],
      imagePath: null,
      confirmedDuplicate: false,
      requestId: 'request-2',
      complexAbilityId: 'herd',
    },
    file: null,
    fileName: null,
    fileType: null,
    uploaded: false,
    submitted: true,
  };
  const recovered = recoverFusionDraftIngredients(
    draft({ pending }),
    new Set(['animal-a', 'animal-b']),
  );

  assert.equal(recovered.draft.pending, pending);
  assert.equal(recovered.clearedUnsubmittedPending, false);
  assert.equal(recovered.pendingNeedsSafeReplay, true);
});
