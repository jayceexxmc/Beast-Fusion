export type OfflineCareAccountState = Record<string, unknown>;

export function selectOfflineActivePet(
  current: OfflineCareAccountState | null,
  petId: string,
  availablePetIds: string[],
): OfflineCareAccountState {
  const normalizedPetId = petId.trim();
  if (!normalizedPetId || !availablePetIds.includes(normalizedPetId)) {
    throw new Error('Choose a companion saved in this local collection.');
  }
  if (current?.exploration != null) {
    throw new Error('Finish the active exploration before switching companions.');
  }
  if (current?.card_id === normalizedPetId) return current;
  return { ...current, card_id: normalizedPetId };
}

export function offlineCareHasActiveExploration(
  careState: OfflineCareAccountState | null,
): boolean {
  return careState?.exploration != null;
}
