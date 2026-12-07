export function FullArtCardFit() {
  const art = "/__mockup/images/full-art-bengal-florican.png";

  return (
    <main className="fa-demo">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&display=swap');
        .fa-demo {
          --forest: #203a32;
          --moss: #d9f078;
          --paper: #f6f1e5;
          --muted: #b8cbbb;
          box-sizing: border-box;
          min-height: 100dvh;
          padding: clamp(22px, 5vw, 54px);
          color: var(--paper);
          background:
            radial-gradient(ellipse at 48% 105%, #456548 0%, transparent 50%),
            #203a32;
          font-family: 'DM Mono', ui-monospace, monospace;
        }
        .fa-demo *, .fa-demo *::before, .fa-demo *::after { box-sizing: border-box; }
        .fa-head {
          display:flex; align-items:flex-end; justify-content:space-between; gap:24px;
          max-width:900px; margin:0 auto 36px; border-bottom:1px solid #ffffff26;
          padding-bottom:18px;
        }
        .fa-kicker { margin:0 0 8px; color:var(--moss); font-size:10px; letter-spacing:.18em; text-transform:uppercase; }
        .fa-title { margin:0; font:600 clamp(27px,4vw,43px)/1 'Fraunces', Georgia, serif; letter-spacing:-.04em; }
        .fa-intro { max-width:270px; margin:0; color:#c1d0c1; font:400 11px/1.65 'DM Mono', monospace; }
        .fa-pair {
          display:flex; align-items:flex-start; justify-content:center;
          gap:clamp(28px,8vw,88px); max-width:900px; margin:0 auto;
        }
        .fa-context { display:flex; flex-direction:column; align-items:center; gap:12px; }
        .fa-label {
          width:100%; display:flex; justify-content:space-between; align-items:center;
          color:#d4dfd1; font-size:9px; letter-spacing:.11em; text-transform:uppercase;
        }
        .fa-label b { color:var(--moss); font-weight:500; }
        .fa-card {
          position:relative; isolation:isolate; overflow:hidden; color:#fff9e8;
          border:1px solid #d9f07880;
          background:#263c2d; box-shadow:0 18px 42px #0a1a1580, inset 0 0 0 3px #192e25;
        }
        .fa-card::before {
          content:""; position:absolute; z-index:-2; inset:0;
          background-image:linear-gradient(180deg,#15281d14 0%,#172b2010 36%,#172b2040 57%,#14271bea 100%),url("${art}");
          background-position:center, center 44%; background-size:cover,cover;
          transform:scale(1.015);
        }
        .fa-card::after {
          content:""; position:absolute; z-index:-1; inset:0; pointer-events:none;
          background:linear-gradient(135deg,#e6efb019,transparent 42%),linear-gradient(0deg,#14271e55,transparent 60%);
        }
        .fa-collection { width:246px; height:348px; border-radius:19px; }
        .fa-battle { width:154px; height:236px; border-radius:15px; }
        .fa-frame {
          position:absolute; inset:7px; border:1px solid #e3edc35c; border-radius:13px;
          pointer-events:none;
        }
        .fa-battle .fa-frame { inset:5px; border-radius:10px; }
        .fa-top {
          position:absolute; inset:14px 15px auto; display:flex; align-items:center;
          justify-content:space-between; z-index:2;
        }
        .fa-battle .fa-top { inset:9px 9px auto; }
        .fa-rarity {
          display:inline-flex; align-items:center; gap:6px; padding:5px 9px;
          border:1px solid #fff5d660; border-radius:999px;
          background:#1a3029c9; color:#f5ebcb;
          font-size:9px; line-height:1; text-transform:uppercase; letter-spacing:.08em;
          backdrop-filter:blur(8px);
        }
        .fa-gem { width:7px; height:7px; border-radius:50%; background:#b7d39b; box-shadow:0 0 0 2px #b7d39b35; }
        .fa-power {
          display:grid; place-items:center; width:37px; height:37px; border-radius:50%;
          border:1px solid #eff4d3b5; background:#1d382de8; color:#fff7d8;
          font-size:17px; font-weight:500; text-shadow:0 1px 4px #000;
          box-shadow:0 2px 9px #08150f70;
        }
        .fa-battle .fa-rarity { gap:4px; padding:4px 6px; font-size:7px; }
        .fa-battle .fa-gem { width:5px; height:5px; }
        .fa-battle .fa-power { width:27px; height:27px; font-size:13px; }
        .fa-copy {
          position:absolute; inset:auto 0 0; padding:65px 18px 16px;
          background:linear-gradient(180deg,transparent 0%,#14271e8c 30%,#14271ef2 68%,#14271ef7 100%);
        }
        .fa-battle .fa-copy { padding:41px 10px 10px; }
        .fa-name {
          margin:0; color:#fbf4df; font:600 25px/.98 'Fraunces', Georgia, serif;
          letter-spacing:-.035em; text-shadow:0 2px 8px #0c1b14;
        }
        .fa-battle .fa-name { font-size:15px; line-height:1.05; }
        .fa-divider { width:100%; height:1px; margin:10px 0 9px; background:linear-gradient(90deg,#d9f078a8,transparent); }
        .fa-battle .fa-divider { margin:6px 0; }
        .fa-meta { display:flex; align-items:center; justify-content:space-between; gap:8px; }
        .fa-common { color:#d7e2cd; font-size:8px; letter-spacing:.14em; text-transform:uppercase; }
        .fa-element {
          display:inline-flex; align-items:center; gap:5px; padding:5px 8px;
          border:1px solid #b9d5d06b; border-radius:7px; background:#dbe9e322;
          color:#e6f0ea; font-size:9px; letter-spacing:.08em; text-transform:uppercase;
        }
        .fa-element::before {
          content:""; width:6px; height:6px; border-radius:50%; background:#b7d9dc;
          box-shadow:0 0 0 2px #b7d9dc33;
        }
        .fa-battle .fa-common { font-size:7px; letter-spacing:.1em; }
        .fa-battle .fa-element { padding:3px 6px; font-size:7px; gap:4px; }
        .fa-battle .fa-element::before { width:5px; height:5px; }
        .fa-caption {
          max-width:290px; margin:0; color:#aabcae; font-size:9px; line-height:1.55;
          text-align:center;
        }
        .fa-caption strong { color:#d9f078; font-weight:500; }
        @media (max-width:560px) {
          .fa-demo { padding:25px 15px 32px; }
          .fa-head { display:block; margin-bottom:28px; }
          .fa-intro { margin-top:11px; max-width:370px; }
          .fa-pair { gap:clamp(14px,6vw,28px); }
          .fa-collection { width:min(58vw,246px); height:auto; aspect-ratio:246 / 348; }
          .fa-battle { width:min(36vw,154px); height:auto; aspect-ratio:154 / 236; }
          .fa-name { font-size:clamp(17px,5vw,25px); }
          .fa-copy { padding-left:12px; padding-right:12px; }
          .fa-battle .fa-name { font-size:clamp(12px,3.5vw,15px); }
        }
      `}</style>
      <header className="fa-head">
        <div>
          <p className="fa-kicker">Beast Fusion · Full-art study</p>
          <h1 className="fa-title">One creature, two reads.</h1>
        </div>
        <p className="fa-intro">
          Illustration runs edge-to-edge while the existing card identity stays intact.
          The photo is cover-cropped, never stretched.
        </p>
      </header>
      <section className="fa-pair" aria-label="Bengal Florican in two card contexts">
        <div className="fa-context">
          <div className="fa-label"><b>Collection</b><span>Specimen · 246 × 348</span></div>
          <article className="fa-card fa-collection" aria-label="Collection card: Bengal Florican, power 4, Common, Air">
            <span className="fa-frame" />
            <div className="fa-top">
              <span className="fa-rarity"><i className="fa-gem" /> Common</span>
              <span className="fa-power">4</span>
            </div>
            <div className="fa-copy">
              <h2 className="fa-name">Bengal<br />Florican</h2>
              <div className="fa-divider" />
              <div className="fa-meta"><span className="fa-common">Common</span><span className="fa-element">Air</span></div>
            </div>
          </article>
          <p className="fa-caption"><strong>Full bleed</strong> keeps the whole card immersive; the deep footer gradient protects the name and element.</p>
        </div>
        <div className="fa-context">
          <div className="fa-label"><b>Battle Arena</b><span>Compact · 154 × 236</span></div>
          <article className="fa-card fa-battle" aria-label="Battle Arena card: Bengal Florican, power 4, Common, Air">
            <span className="fa-frame" />
            <div className="fa-top">
              <span className="fa-rarity"><i className="fa-gem" /> Common</span>
              <span className="fa-power">4</span>
            </div>
            <div className="fa-copy">
              <h2 className="fa-name">Bengal<br />Florican</h2>
              <div className="fa-divider" />
              <div className="fa-meta"><span className="fa-common">Common</span><span className="fa-element">Air</span></div>
            </div>
          </article>
          <p className="fa-caption"><strong>Compact fit</strong> retains the same art treatment and readable stat hierarchy at arena size.</p>
        </div>
      </section>
    </main>
  );
}
