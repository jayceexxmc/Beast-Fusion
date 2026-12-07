import './_group.css';
import { Dices, Sparkles, Swords } from 'lucide-react';

export function Current() {
  return <main className="care care-panel-preview">
    <div className="care-actions">
      <section className="care-act a-battle" data-testid="panel-spar">
        <div className="care-act-top"><Swords size={18} /><h3>Spar</h3><span className="care-act-mark">Ring</span></div>
        <p>Server rolls one die. 50% win, 50% loss. <a className="text-link" href="#odds">Odds</a>. 4 to 6 wins +50 XP, 1 to 3 costs 10 XP. One spar per minute. Spar while exploring is allowed, but pets need more than 20 hunger and must be uninjured.</p>
        <button className="btn" type="button"><Dices size={15} /> Roll</button>
      </section>
    </div>
    <div className="care-extra-activities">
      <section className="care-act a-cleaning" data-testid="panel-cleaning">
        <div className="care-act-top"><Sparkles size={20} /><h3>Cleaning</h3><span className="care-act-mark">Wash tub</span></div>
        <p>A fresh start, once an hour. Always +25 account XP and +10 animal XP.</p>
        <ul className="care-activity-odds">
          <li>90%: 25–100 coins, uniformly chosen</li>
          <li>5%: 1 Fusion Cell</li>
          <li>5%: extra +50 account XP and +50 animal XP</li>
        </ul>
        <p className="row-sub">Animal XP caps at the next level until you claim it. The hourly limit applies across all your companions.</p>
        <button className="btn care-activity-button" type="button" disabled><Sparkles size={18} /> Bring them home first</button>
      </section>
    </div>
    <style>{`
      .care-panel-preview { min-height:100dvh; padding:20px; display:grid; align-content:start; gap:14px; background:linear-gradient(160deg,#182f24,#213b2b 55%,#14251d); }
      .care-actions,.care-extra-activities { display:grid; grid-template-columns:minmax(0,1fr); gap:14px; min-width:0; }
      .care-act { min-width:0; position:relative; display:flex; flex-direction:column; gap:10px; padding:20px; border-radius:22px; overflow:hidden; }
      .care-act-top { display:flex; align-items:center; gap:9px; min-width:0; }
      .care-act h3 { margin:0; font:700 20px var(--app-font-serif); }
      .care-act-mark { margin-left:auto; padding:4px 9px; border:1px solid currentColor; border-radius:99px; font:500 10px var(--app-font-mono); letter-spacing:.08em; text-transform:uppercase; white-space:nowrap; }
      .care-act p { margin:0; font-size:13px; line-height:1.5; }
      .care-act .btn { min-height:46px; display:flex; justify-content:center; align-items:center; gap:8px; padding:10px 14px; border-radius:12px; font-weight:800; }
      .care-act.a-battle { border:4px solid #9c473c; color:#fff4ef; background:#2c5545; box-shadow:inset 0 0 20px #0008,0 0 15px #9c473c66; }
      .care-act.a-battle > * { position:relative; z-index:2; }
      .care-act.a-battle::before { content:""; position:absolute; z-index:1; inset:14px 12px; border:2px solid #f2d3c8; border-radius:10px; box-shadow:inset 0 0 0 5px #ff4500,inset 0 0 0 7px #f2d3c899; pointer-events:none; }
      .care-act.a-battle::after { content:""; position:absolute; z-index:1; inset:5px; pointer-events:none; background:
        radial-gradient(circle,#fff0e8 0 2px,#b94d42 3px 8px,#681d22 9px 11px,transparent 12px) left top/24px 24px no-repeat,
        radial-gradient(circle,#fff0e8 0 2px,#b94d42 3px 8px,#681d22 9px 11px,transparent 12px) right top/24px 24px no-repeat,
        radial-gradient(circle,#fff0e8 0 2px,#b94d42 3px 8px,#681d22 9px 11px,transparent 12px) left bottom/24px 24px no-repeat,
        radial-gradient(circle,#fff0e8 0 2px,#b94d42 3px 8px,#681d22 9px 11px,transparent 12px) right bottom/24px 24px no-repeat; }
      .care-act.a-battle > p { padding:15px; border-radius:8px; background:#e6dfc9; color:#263b32; }
      .care-act.a-battle .text-link { color:#176a4e; }
      .care-act.a-battle .btn { border:1px solid #e6c978; color:#fff9e8; background:linear-gradient(135deg,#aa7a19,#8e5f11); }
      .care-act.a-cleaning { border:2px solid #96c4c4; border-radius:16px; color:#183e48; background:
        radial-gradient(circle at 12% 20%,transparent 0 5px,#fff 6px 7px,transparent 8px),
        radial-gradient(circle at 88% 42%,transparent 0 9px,#effdff 10px 11px,transparent 12px),
        radial-gradient(circle at 72% 84%,transparent 0 4px,#b9edf5 5px 6px,transparent 7px),
        radial-gradient(circle at 30% 68%,transparent 0 3px,#fff 4px 5px,transparent 6px),
        radial-gradient(ellipse at 50% 110%,#61c8dc66,transparent 55%),
        linear-gradient(145deg,#c9e9e9,#b8e0e0 58%,#d8f0ef); box-shadow:inset 0 0 10px #ffffffc7,0 4px 6px #0005,0 0 15px #46b4c855; }
      .care-act.a-cleaning > * { min-width:0; overflow-wrap:anywhere; }
      .care-act.a-cleaning .care-act-top > svg:first-child { color:#167d96; }
      .care-act.a-cleaning h3 { color:#174957; text-shadow:0 1px 0 #ffffffa8; }
      .care-act.a-cleaning .care-act-mark { border-color:#96c4c4; background:#e7f8f8; color:#1d6170; }
      .care-act.a-cleaning .row-sub,.care-act.a-cleaning .care-activity-odds { color:#285968; }
      .care-activity-odds { margin:0; padding-left:24px; font-size:13px; line-height:1.7; }
      .care-act.a-cleaning .care-activity-button { min-height:52px; border:2px solid #96c4c4; color:#f5fdff; background:linear-gradient(135deg,#2d9fb5,#167387); }
      .care-act.a-cleaning .care-activity-button:disabled { opacity:.78; }
      .row-sub { margin:0; font-size:13px; line-height:1.5; }
      @media(max-width:520px) {
        .care-panel-preview { padding:14px; gap:12px; }
        .care-act { padding:22px 16px; }
        .care-act.a-battle::before { inset:14px 10px; }
        .care-act.a-cleaning { padding:18px; }
      }
    `}</style>
    <style>{`
      .care-panel-preview .care-act.a-battle {
        box-sizing:border-box; min-width:0; padding:29px 28px 34px; border:8px solid #33271f; border-radius:19px;
        color:#3b2b20; background:linear-gradient(140deg,#f0e7d2,#ded2b8 58%,#e9dfca);
        box-shadow:0 0 0 2px #75543b,inset 0 0 0 2px #f7e9c9,inset 0 0 20px #80664255,0 12px 24px #050d0980;
      }
      .care-panel-preview .care-act.a-battle::before {
        content:""; position:absolute; z-index:1; inset:10px; border:8px solid #a94239; border-radius:8px;
        background:transparent; box-shadow:inset 0 0 0 2px #e8b8a2,inset 0 0 0 5px #662d2b,0 0 0 2px #30261f;
        pointer-events:none;
      }
      .care-panel-preview .care-act.a-battle::after {
        content:""; position:absolute; z-index:2; inset:3px; pointer-events:none; background:
          radial-gradient(circle,#e4d2a8 0 2px,#986b42 3px 5px,#b7423b 6px 11px,#5b2b28 12px 14px,transparent 15px) left top/30px 30px no-repeat,
          radial-gradient(circle,#e4d2a8 0 2px,#986b42 3px 5px,#b7423b 6px 11px,#5b2b28 12px 14px,transparent 15px) right top/30px 30px no-repeat,
          radial-gradient(circle,#e4d2a8 0 2px,#986b42 3px 5px,#b7423b 6px 11px,#5b2b28 12px 14px,transparent 15px) left bottom/30px 30px no-repeat,
          radial-gradient(circle,#e4d2a8 0 2px,#986b42 3px 5px,#b7423b 6px 11px,#5b2b28 12px 14px,transparent 15px) right bottom/30px 30px no-repeat;
      }
      .care-panel-preview .care-act.a-battle > * { position:relative; z-index:3; }
      .care-panel-preview .care-act.a-battle .care-act-top { gap:12px; }
      .care-panel-preview .care-act.a-battle .care-act-top > svg:first-child {
        box-sizing:content-box; width:22px; height:22px; padding:10px; flex:none; border:1px solid #d5b48a; border-radius:13px;
        color:#f4e9d5; background:linear-gradient(145deg,#32483a,#1e3329); box-shadow:0 3px 7px #0005;
      }
      .care-panel-preview .care-act.a-battle h3 { color:#392b21; font:700 22px Georgia,serif; text-shadow:0 1px #fff7e6; }
      .care-panel-preview .care-act.a-battle .care-act-mark { border-color:#7c6751; background:#f2e8d4; color:#473728; }
      .care-panel-preview .care-act.a-battle > p { padding:0; border-radius:0; background:transparent; color:#3b2b20; line-height:1.55; text-shadow:0 1px #fff8e9; }
      .care-panel-preview .care-act.a-battle .text-link { color:#236b54; }
      .care-panel-preview .care-act.a-battle .btn { min-height:48px; border:2px solid #d8bd8b; border-radius:11px; background:linear-gradient(135deg,#614633,#38291f); color:#fff5e4; box-shadow:0 3px 8px #0004,inset 0 1px #ffffff40; }
      .care-panel-preview .care-act.a-cleaning {
        isolation:isolate; overflow:hidden; padding:20px; border:5px solid #4ca9b7; border-radius:25px;
        color:#123a43; background:linear-gradient(145deg,#ccf7f8 0%,#78dce5 47%,#d8fbfa 100%);
        box-shadow:0 0 0 2px #c7f9fb,inset 0 0 0 2px #ffffffc0,inset 0 -12px 25px #168da555,0 10px 22px #001d2866;
      }
      .care-panel-preview .care-act.a-cleaning::before {
        content:""; position:absolute; z-index:0; inset:0; pointer-events:none; opacity:.88; background:
          radial-gradient(circle at 8px 10px,#ffffffd0 0 1px,#8de3eaaa 2px 3px,transparent 4px) 0 0/32px 39px repeat,
          radial-gradient(circle at 16px 16px,#ffffffc4 0 2px,#a5f0f388 3px 4px,transparent 5px) 7px 8px/53px 47px repeat,
          radial-gradient(circle at 8% 11%,#ffffff 0 2px,#a8f2f5 3px 5px,#ffffffa8 6px,transparent 8px),
          radial-gradient(circle at 24% 7%,#ffffff 0 2px,#91e6ed 3px 4px,transparent 6px),
          radial-gradient(circle at 46% 12%,#ffffff 0 3px,#8de3ea 4px 6px,transparent 8px),
          radial-gradient(circle at 69% 8%,#ffffff 0 2px,#a5f0f3 3px 5px,transparent 7px),
          radial-gradient(circle at 92% 14%,#ffffff 0 3px,#91e6ed 4px 6px,transparent 8px),
          radial-gradient(circle at 14% 39%,#ffffff 0 2px,#8de3ea 3px 5px,transparent 7px),
          radial-gradient(circle at 83% 35%,#ffffff 0 3px,#91e6ed 4px 6px,transparent 8px),
          radial-gradient(circle at 3% 52%,#ffffff 0 1px,#91e6ed 2px 4px,transparent 6px),
          radial-gradient(circle at 18% 24%,#ffffff 0 2px,#a5f0f3 3px 4px,transparent 6px),
          radial-gradient(circle at 35% 29%,#ffffff 0 1px,#91e6ed 2px 4px,transparent 6px),
          radial-gradient(circle at 58% 31%,#ffffff 0 2px,#a5f0f3 3px 5px,transparent 7px),
          radial-gradient(circle at 71% 53%,#ffffff 0 1px,#91e6ed 2px 4px,transparent 6px),
          radial-gradient(circle at 97% 53%,#ffffff 0 2px,#a5f0f3 3px 5px,transparent 7px),
          radial-gradient(circle at 40% 66%,#ffffff 0 2px,#91e6ed 3px 5px,transparent 7px),
          radial-gradient(circle at 52% 78%,#ffffff 0 1px,#a5f0f3 2px 4px,transparent 6px),
          radial-gradient(circle at 78% 93%,#ffffff 0 2px,#91e6ed 3px 5px,transparent 7px),
          radial-gradient(circle at 88% 57%,#ffffff 0 1px,#a5f0f3 2px 4px,transparent 6px),
          radial-gradient(circle at 26% 96%,#ffffff 0 2px,#91e6ed 3px 5px,transparent 7px),
          radial-gradient(circle at 7% 90%,#ffffff 0 1px,#a5f0f3 2px 4px,transparent 6px),
          radial-gradient(circle at 9% 72%,#ffffff 0 3px,#8de3ea 4px 6px,transparent 8px),
          radial-gradient(circle at 28% 83%,#ffffff 0 2px,#a5f0f3 3px 5px,transparent 7px),
          radial-gradient(circle at 64% 87%,#ffffff 0 3px,#91e6ed 4px 6px,transparent 8px),
          radial-gradient(circle at 91% 76%,#ffffff 0 2px,#a5f0f3 3px 5px,transparent 7px);
      }
      .care-panel-preview .care-act.a-cleaning::after {
        content:""; position:absolute; z-index:0; inset:0; pointer-events:none; opacity:.14; background:
          repeating-radial-gradient(ellipse at 40% 10%,transparent 0 22px,#f8ffff 23px 24px,transparent 25px 46px),
          linear-gradient(160deg,transparent 33%,#ffffff52 34%,transparent 36%,transparent 67%,#ffffff45 68%,transparent 70%);
      }
      .care-panel-preview .care-act.a-cleaning > * { position:relative; z-index:1; }
      .care-panel-preview .care-act.a-cleaning .care-act-top > svg:first-child {
        box-sizing:content-box; width:22px; height:22px; padding:9px; flex:none; border:1px solid #b5f6f6; border-radius:13px;
        color:#d8fbff; background:linear-gradient(145deg,#176a7b,#0e4f64); box-shadow:0 3px 7px #07526855;
      }
      .care-panel-preview .care-act.a-cleaning h3 { color:#123c48; text-shadow:0 1px #ffffffd9; }
      .care-panel-preview .care-act.a-cleaning .care-act-mark { border:1px solid #5cb3bd; background:#e8ffffd9; color:#135b68; }
      .care-panel-preview .care-act.a-cleaning .row-sub,
      .care-panel-preview .care-act.a-cleaning .care-activity-odds { color:#174a56; text-shadow:0 1px #ffffffbb; }
      .care-panel-preview .care-act.a-cleaning .care-activity-button {
        min-height:52px; border:2px solid #d5ffff; border-radius:12px; color:#f4ffff;
        background:linear-gradient(135deg,#197e91,#126478); box-shadow:0 3px 8px #03455655,inset 0 1px #ffffff75;
      }
      .care-panel-preview .care-act.a-cleaning .care-activity-button:disabled { opacity:.9; }
      @media(max-width:520px) {
        .care-panel-preview .care-act.a-battle { padding:30px 27px 36px; }
        .care-panel-preview .care-act.a-battle::before { inset:11px; }
        .care-panel-preview .care-act.a-cleaning { padding:20px; }
      }
    `}</style>
  </main>;
}
