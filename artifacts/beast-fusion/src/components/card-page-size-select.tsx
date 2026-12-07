export type CardPageSize = 20 | 21 | 30 | 40;
export type CollectionPageSize = CardPageSize | 21;

export function CardPageSizeSelect({
  value,
  onChange,
  testId,
  sizes,
}: {
  value: CardPageSize;
  onChange: (value: CardPageSize) => void;
  testId: string;
  sizes?: readonly CardPageSize[];
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
      <span className="row-sub">Cards per page</span>
      <select
        className="select"
        style={{ width: 'auto', minWidth: 76 }}
        value={value}
        onChange={(event) => onChange(Number(event.target.value) as CardPageSize)}
        aria-label="Cards per page"
        data-testid={testId}
      >
        {(sizes ?? [20, 30, 40]).map((size) => <option key={size} value={size}>{size}</option>)}
      </select>
    </label>
  );
}
