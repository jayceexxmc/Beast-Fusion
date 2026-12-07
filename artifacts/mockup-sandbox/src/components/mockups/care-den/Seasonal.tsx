import './_group.css';
import { useState } from 'react';
import { ArrowLeft, BookOpen, Compass, Cpu, Dices, Hand, Leaf, Sparkles, Star, Swords, Utensils } from 'lucide-react';

function CreatureArt({ variant = 'hare' }: { variant?: 'hare' | 'murrelet' }) {
  return <svg viewBox="0 0 180 180" aria-hidden="true">
    <ellipse cx="90" cy="145" rx="56" ry="12" fill="#293d3020" />
    {variant === 'hare' ? <>
      <path d="M56 76C48 40 54 12 68 12c13 0 12 39 17 62M105 73c4-41 17-61 28-55 10 7-2 43-8 66" fill="#caa35b" stroke="#765c32" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="91" cy="100" rx="50" ry="37" fill="#d7bc7c" />
      <circle cx="128" cy="85" r="23" fill="#e1c98e" /><circle cx="136" cy="79" r="4" fill="#22372d" />
      <path d="M152 92l10 4-10 5" fill="#79573c" /><circle cx="53" cy="122" r="14" fill="#efe1bd" />
    </> : <>
      <ellipse cx="87" cy="101" rx="57" ry="35" fill="#6f776e" /><circle cx="129" cy="85" r="22" fill="#777e73" />
      <path d="M137 86l21 7-21 7" fill="#b28b5d" /><path d="M51 103c23 4 39 14 52 29-25 4-45-5-60-20" fill="#dce4db" />
      <circle cx="136" cy="79" r="4" fill="#17221d" /><path d="M73 131v12m31-12v12" stroke="#6e4d34" strokeWidth="5" strokeLinecap="round" />
    </>}
  </svg>;
}

export function Seasonal() {
  const [notice, setNotice] = useState('');
  const act = (label: string) => setNotice(`${label} is ready for your companion.`);
  const action = (label: string, className = '') => <button className={className} onClick={() => act(label)}>{label}</button>;

  return <main className="care-preview seasonal-den">
    <div className="autumn-canopy" aria-hidden="true">
      <span className="canopy-glow" />
      <i className="leaf leaf-one" /><i className="leaf leaf-two" /><i className="leaf leaf-three" /><i className="leaf leaf-four" />
      <span className="canopy-label"><Leaf size={12} /> OCTOBER · THE DEN TURNS</span>
    </div>
    <header className="care-head">
      <button className="icon-btn" aria-label="Back to minigames" onClick={() => act('Return')}><ArrowLeft size={16} /></button>
      <div className="season-title"><div className="eyebrow">Minigame · Care Den</div><h1>Raise your companions, <span>well.</span></h1></div>
      <div className="care-wallet"><span className="care-chip"><Utensils size={14} /> 32 food</span><span className="care-chip cell"><Cpu size={14} /> 1 cell</span></div>
    </header>
    <div className="care-banner"><BookOpen size={14} /> Levels, trips and spars are random. See the reward odds guide first.</div>
    {notice && <div className="season-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}

    <section className="care-roster">
      <div className="section-head"><div><div className="eyebrow">Care Den roster</div><h2>Active pet slots</h2></div><span className="pill">2 / 2 occupied</span></div>
      <div className="care-roster-grid">
        <article className="care-slot selected">
          <div className="care-slot-top"><span className="care-slot-number">Slot 1</span><span className="care-slot-active">Using for activities</span></div>
          <div className="care-slot-creature"><div className="care-art"><CreatureArt /></div><div className="care-slot-details"><strong>Breeze Hare</strong><span className="row-sub">Level 7 · 130/200 XP</span></div></div>
          <div className="care-slot-xp"><span /></div><div className="care-slot-actions">{action('Current activity pet', 'secondary')}{action('Change pet')}</div>
          {action('Send this pet exploring')}{action('★  Claim level 8')}
        </article>
        <article className="care-slot">
          <div className="care-slot-top"><span className="care-slot-number">Slot 2</span><span className="care-slot-active">Using for activities</span></div>
          <div className="care-slot-creature"><div className="care-art"><CreatureArt variant="murrelet" /></div><div className="care-slot-details"><strong>Woolly Murrelet</strong><span className="row-sub">Level 1 · 130/200 XP</span></div></div>
          <div className="care-slot-xp"><span /></div><div className="care-slot-exploration"><strong>Done exploring</strong><br />Ready to return for rewards</div>
          <div className="care-slot-actions">{action('Use for activities', 'secondary')}{action('Change pet')}</div>{action('Bring this pet home')}
        </article>
      </div>
    </section>

    <section className="care-stage">
      <div className="stage-vine" aria-hidden="true"><span /><span /><span /><span /><span /></div>
      <div className="care-portrait"><div className="portrait-leaf" aria-hidden="true"><Leaf size={19} /></div><CreatureArt variant="murrelet" /></div>
      <div className="care-info">
        <div className="eyebrow">Current activity pet</div><div className="care-name-row"><h2>Woolly Murrelet</h2><span className="care-lvl">Lv 1</span></div>
        <p className="row-sub">Your companion is growing with every visit.</p><div className="care-xpbar"><span /></div>
        <div className="row-sub">130 / 200 XP <span style={{ float: 'right' }}>Passive +10 XP per hour</span></div>
        <div className="seasonal-weather"><span className="weather-dot" /> A crisp breeze rustles through the den</div>
      </div>
    </section>

    <section className="care-actions">
      <article className="care-act a-feed"><div className="care-act-top"><Utensils size={18} /><h3>Feed</h3></div><p>Each meal costs 1 food. Bundles give bonus pet XP. You have 32 food.</p>{action('Feed ×1')}</article>
      <article className="care-act a-explore"><div className="care-act-top"><Compass size={18} /><h3>Explore</h3></div><p>Out for 1 to 10 minutes. The server decides what your companion finds.</p><div className="row-sub">Reward odds · 3 minute trip</div>{action('Bring them home')}</article>
      <article className="care-act a-battle"><div className="care-act-top"><Swords size={18} /><h3>Spar</h3></div><p>Server rolls one die. 50% win, 50% loss. One spar per minute.</p><div className="row-sub"><Dices size={13} /> Wins +50 XP</div>{action('Roll')}</article>
    </section>
    <section className="care-extra"><article><Sparkles size={17} /> Cleaning · The Bath<br /><span className="row-sub">A fresh start, once per hour.</span></article><article><Sparkles size={17} /> Breeding · The Nest<br /><span className="row-sub">Bring two companions together.</span></article></section>
    <style>{`
      .seasonal-den { --autumn-ink:#382b20; --autumn-rust:#a64f2a; --autumn-gold:#d09b4b; position:relative; isolation:isolate; overflow:hidden; min-height:100dvh; padding:28px clamp(16px,3vw,42px) 34px; background:#e9e3d5; color:#352d25; }
      .seasonal-den:before { content:"";position:absolute;z-index:-2;inset:0 0 auto;height:230px;background:radial-gradient(ellipse at 77% 0%,#e8b76d 0%,#d89a54 19%,#87603f 45%,#394539 80%,#e9e3d5 100%);opacity:.28;pointer-events:none; }
      .autumn-canopy { position:absolute;z-index:-1;inset:0 0 auto;height:140px;overflow:hidden;pointer-events:none;background:linear-gradient(180deg,#4332261a,transparent); }
      .canopy-glow { position:absolute;right:11%;top:-96px;width:300px;height:180px;border-radius:50%;background:#f4d18d66;filter:blur(32px); }
      .canopy-label { position:absolute;right:clamp(16px,4vw,48px);top:9px;display:flex;align-items:center;gap:6px;color:#855a31;font:500 9px var(--app-font-mono);letter-spacing:1.3px; }
      .leaf { position:absolute;width:14px;height:9px;background:#ad5e33;border-radius:100% 0 100% 0;transform:rotate(-30deg);opacity:.67; }
      .leaf-one {right:8%;top:37px;transform:rotate(42deg);background:#bd7137}.leaf-two{right:21%;top:78px;transform:rotate(4deg);background:#8c693a}.leaf-three{right:35%;top:28px;transform:rotate(70deg);background:#c17c3d}.leaf-four{left:5%;top:108px;transform:rotate(-20deg);background:#a64f2a}
      .seasonal-den .care-head { position:relative;z-index:1;padding:11px 14px 13px;border-radius:16px;border:1px solid #b9814b66;background:linear-gradient(105deg,#fbf5e7e8,#f5e6ca9e 72%,#e9c78c66);box-shadow:0 7px 18px #513b2210; }
      .seasonal-den .care-head h1 {font-size:clamp(25px,3vw,36px);color:#43352a;letter-spacing:-1.3px}.season-title h1 span{color:#a65430}
      .seasonal-den .eyebrow {color:#806348}.seasonal-den .icon-btn{background:#eee3d0;border-color:#d5c3a5;color:#514334;cursor:pointer}
      .seasonal-den .care-chip {background:#f4dfae;color:#68471d}.seasonal-den .care-chip.cell{background:#d7e2d4;color:#395541}
      .seasonal-den .care-banner {background:#3e4938;color:#f5ecdc;border:1px solid #a77b4c;box-shadow:0 4px 10px #45301b12}
      .seasonal-den .care-roster {background:#f7f2e7;border-color:#d7c6a9;box-shadow:0 8px 22px #57442a0a}
      .seasonal-den .pill{background:#ece2cd;color:#73512c}.seasonal-den .care-slot{background:#f5f0e4;border-color:#d7c8ac}
      .seasonal-den .care-slot.selected{border-color:#b26a37;box-shadow:0 0 0 2px #b26a3724}
      .seasonal-den .care-slot-active{color:#80502e}.seasonal-den .care-art{background:linear-gradient(145deg,#f4d8a0,#e6e0c4)}
      .seasonal-den .care-slot-xp,.seasonal-den .care-xpbar{background:#e5dcc9}
      .seasonal-den .care-slot-xp span,.seasonal-den .care-xpbar span{background:linear-gradient(90deg,#a65430,#d49b45)}
      .seasonal-den .care-slot-actions button,.seasonal-den .care-slot>button,.seasonal-den .care-act button{background:#81502f;color:#fff8e9;cursor:pointer;transition:transform .18s,opacity .18s}
      .seasonal-den button:hover{transform:translateY(-1px);opacity:.9}.seasonal-den .care-slot-actions .secondary{background:#e8decc;color:#46392b}
      .seasonal-den .care-slot-exploration{background:#f1e7d1;border-color:#c98b4e;color:#694527}
      .seasonal-den .care-stage{position:relative;overflow:hidden;background:radial-gradient(circle at 78% 7%,#f0d398 0 9%,transparent 29%),linear-gradient(115deg,#e9d5ad,#d8dfc7 55%,#e1c69e);border:1px solid #c39865;box-shadow:inset 0 0 0 5px #fff5df52,0 10px 22px #47341c12}
      .seasonal-den .care-portrait{position:relative;z-index:1;background:linear-gradient(145deg,#efe1bd,#c8d1b5);border:1px solid #bb8952;box-shadow:0 12px 24px #513a2224}
      .seasonal-den .care-lvl{background:#4a4b35;color:#f1d591}.seasonal-den .care-info h2{color:#413329}
      .seasonal-den .care-actions{gap:12px}.seasonal-den .care-act{min-height:200px;border:1px solid #d3b57f;box-shadow:0 8px 18px #49351b0b}
      .seasonal-den .a-feed{background:#f3dfb2;color:#54401f}.seasonal-den .a-explore{background:#445343;color:#f5eddd;border-color:#657455}.seasonal-den .a-battle{background:#ead0bf;color:#593720;border-color:#c99a78}
      .seasonal-den .care-extra article{background:#e1e7d8;color:#3b4c3a;border:1px solid #c3cbb5}.seasonal-den .care-extra article:last-child{background:#eee0c9;color:#594128;border-color:#d6bd99}
      .seasonal-weather{display:flex;align-items:center;gap:7px;margin-top:15px;color:#766244;font:500 10px var(--app-font-mono);letter-spacing:.1px}
      .weather-dot{width:7px;height:7px;border-radius:50%;background:#b66c37;box-shadow:0 0 0 3px #b66c3720}
      .stage-vine{position:absolute;inset:0 0 auto;height:22px;display:flex;justify-content:space-around;pointer-events:none;opacity:.56}
      .stage-vine span{width:20px;height:11px;border-radius:100% 0 100% 0;background:#79844e;transform:rotate(-35deg)}
      .stage-vine span:nth-child(even){transform:rotate(140deg);background:#a85c32}.portrait-leaf{position:absolute;top:12px;right:12px;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#e4c58f;color:#8f5c32}
      .season-notice{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:-7px 0 14px;padding:9px 13px;border-radius:10px;background:#f4ead4;border:1px solid #d5b789;color:#644a2d;font-size:12px}
      .season-notice button{border:0;background:none;color:inherit;font-size:18px;cursor:pointer}
      @media(max-width:760px){.seasonal-den{padding:18px 14px 26px}.seasonal-den .care-head{flex-wrap:wrap}.seasonal-den .care-head h1{font-size:26px}.seasonal-den .care-wallet{margin-left:0}.seasonal-den .care-roster-grid{grid-template-columns:1fr}.seasonal-den .care-stage{grid-template-columns:1fr}.seasonal-den .care-portrait{max-height:260px}.seasonal-den .care-actions{grid-template-columns:1fr}.seasonal-den .care-act{min-height:172px}.seasonal-den .care-extra{grid-template-columns:1fr}.canopy-label{top:auto;bottom:8px}}
    `}</style>
  </main>;
}
