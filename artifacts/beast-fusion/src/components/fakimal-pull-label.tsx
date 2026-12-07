/** Use the copy count saved in the pull receipt, not today's collection. */
export function FakimalPullLabel({ copies, testId }: { copies: number; testId?: string }) {
  const isNew = copies === 1;
  return <span className={`fakimal-pull-label ${isNew ? 'is-new' : 'is-duplicate'}`}
    data-testid={testId}
    aria-label={isNew ? 'New Fakimal added to your collection' : 'Duplicate Fakimal added to your collection'}>
    {isNew ? 'NEW' : 'DUPLICATE'}
  </span>;
}
