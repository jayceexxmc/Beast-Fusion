import './_group.css';

const kinds = ['blue', 'blue', 'orange', 'blue', 'green', 'purple', 'blue', 'orange', 'blue', 'blue', 'purple', 'blue', 'blue', 'green', 'blue', 'orange', 'blue', 'blue', 'blue', 'purple', 'orange', 'blue', 'green', 'blue', 'blue', 'blue', 'orange', 'blue', 'purple', 'blue', 'orange', 'blue', 'blue', 'green', 'blue', 'blue', 'orange', 'blue', 'purple', 'blue', 'orange', 'blue', 'blue', 'blue', 'green', 'blue', 'orange', 'blue', 'blue', 'purple', 'blue', 'orange', 'blue', 'blue', 'green', 'blue'];

export function Current() {
  return <main className="bp-demo">
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', marginBottom: 14 }}>
      <div>
        <div style={{ color: '#a6b9a7', fontSize: 9, letterSpacing: 2 }}>THE PEGGLE MACHINE · LEVEL 4</div>
        <strong style={{ display: 'block', marginTop: 5, fontSize: 30 }}>18,450 <small style={{ color: '#97aa9b', fontSize: 9 }}>LEVEL SCORE</small></strong>
      </div>
      <div style={{ color: '#d9ef83', textAlign: 'right', fontSize: 10 }}>BALLS<br/><strong style={{ color: '#f7f1df', fontSize: 22 }}>7 / 10</strong></div>
    </header>
    <section style={{ padding: 7, border: '1px solid #94a88b55', borderRadius: 18, background: 'linear-gradient(145deg,#8aa079,#455c4b 58%,#283f36)' }}>
      <svg viewBox="0 0 1000 1500" style={{ display: 'block', width: '100%', borderRadius: 12 }}>
        <defs><linearGradient id="current-wash" x2=".9" y2="1"><stop stopColor="#304a41"/><stop offset="1" stopColor="#172c29"/></linearGradient></defs>
        <rect width="1000" height="1500" rx="46" fill="url(#current-wash)"/>
        <path d="M500 8 L575 235" fill="none" stroke="#e5f4a6" strokeDasharray="12 16" strokeWidth="4" opacity=".5"/>
        <path d="M560 1418 Q500 1480 440 1418 M470 1420 Q500 1462 530 1420" fill="none" stroke="#f8f1d8" strokeWidth="9"/>
        {kinds.map((kind, index) => {
          const row = Math.floor(index / 7), col = index % 7;
          const x = 115 + col * 128 + (row % 2 ? 18 : 0), y = 280 + row * 155;
          const colors: Record<string, string> = { blue: '#68c4de', orange: '#f29264', green: '#a6dc76', purple: '#c8a0ef' };
          return <g key={index} transform={`translate(${x} ${y})`}><circle cy="4" r={kind === 'orange' ? 18 : 14} fill="#0a1915" opacity=".42"/><circle r={kind === 'orange' ? 15 : 11} fill={colors[kind]} stroke="#fff7db" strokeWidth="4"/><circle cx="-4" cy="-5" r="3" fill="#fff8df" opacity=".78"/></g>;
        })}
        <circle cx="500" cy="68" r="25" fill="#d9ef83" stroke="#fffbdc" strokeWidth="7"/><circle cx="500" cy="68" r="11" fill="#416248"/>
      </svg>
    </section>
    <section style={{ marginTop: 14, padding: 12, border: '1px solid #82978338', borderRadius: 14, background: '#ffffff08' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10 }}><b>Launch angle</b><b style={{ color: '#e4f19f' }}>+0.42 rad</b></div>
      <input type="range" min="-1.2" max="1.2" defaultValue=".42" style={{ width: '100%', accentColor: '#d9ef83', margin: '12px 0' }}/>
      <button style={{ width: '100%', minHeight: 48, border: 0, borderRadius: 11, color: '#253a30', background: '#f19765', fontWeight: 800 }}>Launch ball</button>
    </section>
  </main>;
}
