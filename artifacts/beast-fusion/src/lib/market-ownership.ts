export function marketOwnershipLabel(copies: number): string {
  if (copies <= 0) return 'New to your collection';
  return `Already owned · ${copies.toLocaleString()} ${copies === 1 ? 'copy' : 'copies'}`;
}
