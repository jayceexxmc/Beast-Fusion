export const COMPLEX_BATTLE_SLOTS_PER_PAGE = 4;

export function complexSlotPageFor(slot: number) {
  return Math.max(0, Math.floor(slot / COMPLEX_BATTLE_SLOTS_PER_PAGE));
}

export function complexLanePageCount(...slotCounts: number[]) {
  const maxSlots = Math.max(COMPLEX_BATTLE_SLOTS_PER_PAGE, ...slotCounts);
  return Math.ceil(maxSlots / COMPLEX_BATTLE_SLOTS_PER_PAGE);
}

export function complexLanePageSlots(page: number) {
  const first = Math.max(0, page) * COMPLEX_BATTLE_SLOTS_PER_PAGE;
  return Array.from({ length: COMPLEX_BATTLE_SLOTS_PER_PAGE }, (_, index) => first + index);
}

export function complexLaneHasPageContent(page: number, slotLimit: number, occupiedSlots: Iterable<number> = []) {
  const slots = complexLanePageSlots(page);
  const occupied = new Set(occupiedSlots);
  return slots.some((slot) => slot < slotLimit || occupied.has(slot));
}

export function complexFirstOpenSlot(
  slotLimit: number,
  occupiedSlots: Iterable<number>,
  preferredPage?: number,
  preferredSlot?: number,
) {
  const limit = Math.max(0, Math.floor(slotLimit));
  const occupied = new Set(occupiedSlots);
  if (preferredSlot != null && preferredSlot >= 0 && preferredSlot < limit && !occupied.has(preferredSlot)) {
    return preferredSlot;
  }
  const findOpen = (start: number, end: number) =>
    Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index)
      .find((slot) => !occupied.has(slot)) ?? -1;
  if (preferredPage != null) {
    const pageStart = Math.max(0, Math.floor(preferredPage)) * COMPLEX_BATTLE_SLOTS_PER_PAGE;
    const pageSlot = findOpen(pageStart, Math.min(limit, pageStart + COMPLEX_BATTLE_SLOTS_PER_PAGE));
    if (pageSlot >= 0) return pageSlot;
  }
  return findOpen(0, limit);
}

export function complexBattlefieldBaseCapacity(lanes = 3, slotsPerSide = COMPLEX_BATTLE_SLOTS_PER_PAGE, sides = 2) {
  return lanes * slotsPerSide * sides;
}
