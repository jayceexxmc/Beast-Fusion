export function dailySpinnerCardOwnershipMessage(isNew: boolean | undefined) {
  if (isNew === true) return 'New card — added as your first copy.';
  if (isNew === false) return 'Duplicate — you already owned this card.';
  return 'This earlier reward did not record whether the card was new or a duplicate.';
}
