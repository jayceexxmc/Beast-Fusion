export function shouldWarnForUnsavedDeck(draft: string, saved: string, dismissed: string | null) {
  return draft !== saved && draft !== dismissed;
}
