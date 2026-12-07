import './_group.css';
import { ArrowLeft, BookOpen, Compass, Cpu, Dices, Hand, Sparkles, Star, Swords, Utensils } from 'lucide-react';

function CreatureArt({ variant = 'hare' }: { variant?: 'hare' | 'murrelet' }) {
  return <svg viewBox="0 0 180 180" aria-hidden="true">
    <ellipse cx="90" cy="145" rx="56" ry="12" fill="#293d3020" />
    {variant === 'hare' && <>
      <path d="M56 76C48 40 54 12 68 12c13 0 12 39 17 62M105 73c4-41 17-61 28-55 10 7-2 43-8 66" fill="#caa35b" stroke="#765c32" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="91" cy="100" rx="50" ry="37" fill="#d7bc7c" />
      <circle cx="128" cy="85" r="23" fill="#e1c98e" />
      <circle cx="136" cy="79" r="4" fill="#22372d" />
      <path d="M152 92l10 4-10 5" fill="#79573c" />
      <circle cx="53" cy="122" r="14" fill="#efe1bd" />
    </>}
    {variant === 'murrelet' && <>
      <ellipse cx="87" cy="101" rx="57" ry="35" fill="#6f776e" />
      <circle cx="129" cy="85" r="22" fill="#777e73" />
      <path d="M137 86l21 7-21 7" fill="#b28b5d" />
      <path d="M51 103c23 4 39 14 52 29-25 4-45-5-60-20" fill="#dce4db" />
      <circle cx="136" cy="79" r="4" fill="#17221d" />
      <path d="M73 131v12m31-12v12" stroke="#6e4d34" strokeWidth="5" strokeLinecap="round" />
    </>}
  </svg>;
}

export function Current() {
  return <main className="care-preview">
    <header className="care-head">
      <button className="icon-btn" aria-label="Back"><ArrowLeft size={16} /></button>
      <div><div className="eyebrow">Minigame · Care Den</div><h1>Raise your companions, <span>well.</span></h1></div>
      <div className="care-wallet"><span className="care-chip"><Utensils size={14} /> 32 food</span><span className="care-chip cell"><Cpu size={14} /> 1 cell</span></div>
    </header>
    <div className="care-banner"><BookOpen size={14} /> Levels, trips and spars are random. See the reward odds guide first.</div>

    <section className="care-roster">
      <div className="section-head"><div><div className="eyebrow">Care Den roster</div><h2>Active pet slots</h2></div><span className="pill">2 / 2 occupied</span></div>
      <div className="care-roster-grid">
        <article className="care-slot selected">
          <div className="care-slot-top"><span className="care-slot-number">Slot 1</span><span className="care-slot-active">Using for activities</span></div>
          <div className="care-slot-creature"><div className="care-art"><CreatureArt /></div><div className="care-slot-details"><strong>Breeze Hare</strong><span className="row-sub">Level 7 · 130/200 XP</span></div></div>
          <div className="care-slot-xp"><span /></div><div className="care-slot-actions"><button className="secondary">Current activity pet</button><button>Change pet</button></div><button>Send this pet exploring</button><button><Star size={13} /> Claim level 8</button>
        </article>
        <article className="care-slot">
          <div className="care-slot-top"><span className="care-slot-number">Slot 2</span><span className="care-slot-active">Using for activities</span></div>
          <div className="care-slot-creature"><div className="care-art"><CreatureArt variant="murrelet" /></div><div className="care-slot-details"><strong>Woolly Murrelet</strong><span className="row-sub">Level 1 · 130/200 XP</span></div></div>
          <div className="care-slot-xp"><span /></div><div className="care-slot-exploration"><strong>Done exploring</strong><br />Ready to return for rewards</div><div className="care-slot-actions"><button className="secondary">Use for activities</button><button>Change pet</button></div><button>Bring this pet home</button>
        </article>
      </div>
    </section>

    <section className="care-stage">
      <div className="care-portrait"><CreatureArt variant="murrelet" /></div>
      <div className="care-info">
        <div className="eyebrow">Current activity pet</div><div className="care-name-row"><h2>Woolly Murrelet</h2><span className="care-lvl">Lv 1</span></div>
        <p className="row-sub">Your companion is growing with every visit.</p><div className="care-xpbar"><span /></div><div className="row-sub">130 / 200 XP <span style={{ float: 'right' }}>Passive +10 XP per hour</span></div>
      </div>
    </section>

    <section className="care-actions">
      <article className="care-act a-feed"><div className="care-act-top"><Utensils size={18} /><h3>Feed</h3></div><p>Each meal costs 1 food. Bundles give bonus pet XP. You have 32 food.</p><button>Feed ×1</button></article>
      <article className="care-act a-explore"><div className="care-act-top"><Compass size={18} /><h3>Explore</h3></div><p>Out for 1 to 10 minutes. The server decides what your companion finds.</p><div className="row-sub">Reward odds · 3 minute trip</div><button><Hand size={14} /> Bring them home</button></article>
      <article className="care-act a-battle"><div className="care-act-top"><Swords size={18} /><h3>Spar</h3></div><p>Server rolls one die. 50% win, 50% loss. One spar per minute.</p><div className="row-sub"><Dices size={13} /> Wins +50 XP</div><button>Roll</button></article>
    </section>
    <section className="care-extra"><article><Sparkles size={17} /> Cleaning · The Bath<br /><span className="row-sub">A fresh start, once per hour.</span></article><article><Sparkles size={17} /> Breeding · The Nest<br /><span className="row-sub">Bring two companions together.</span></article></section>
  </main>;
}
