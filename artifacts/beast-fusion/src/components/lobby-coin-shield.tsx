export function LobbyCoinShield({ balance, selected, max, disabled, onChange }: {
  balance: number | null; selected: number; max: number; disabled: boolean; onChange: (value: number) => void;
}) {
  const available = Math.max(0, Math.min(max, balance ?? 0));
  const value = Math.max(0, Math.min(Math.floor(selected), available));
  return <div className="btn secondary" style={{ display: 'grid', gap: 6, whiteSpace: 'normal', minWidth: 0, textAlign: 'left' }} data-testid="choice-coin-shield">
    <label htmlFor="coin-shield-count">Coin Shields to use</label>
    <select
      id="coin-shield-count"
      className="input"
      aria-label="Coin Shields to use"
      value={value}
      disabled={disabled || balance === null || available === 0}
      onChange={(event) => onChange(Number(event.target.value))}
      data-testid="input-coin-shield"
    >
      <option value={0}>0 · Off</option>
      {Array.from({ length: available }, (_, index) => index + 1).map((count) => (
        <option key={count} value={count}>{count} shield{count === 1 ? '' : 's'} · up to {(count * 1_000).toLocaleString()} coins</option>
      ))}
    </select>
    <span className="row-sub">
      {balance === null ? 'Loading shield balance…' : `${balance} Coin Shields available. Each selected shield protects up to 1,000 coins from a loss.`}
    </span>
  </div>;
}
