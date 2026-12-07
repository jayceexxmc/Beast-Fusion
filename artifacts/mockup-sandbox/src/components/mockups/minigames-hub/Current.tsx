import {
  ArrowRight, Bot, Check, Clock3, Coins, Dices, Globe2, HeartPulse,
  Layers, LockKeyhole, Play, Search, Sparkles, Swords, Trophy, Users,
} from "lucide-react";
import "./_group.css";
import "./current.css";

const cardGames = [
  {
    key: "youknow",
    title: "YouKnow",
    tag: "Shed your hand",
    blurb: "Match colour or value, wilds anywhere. Call YouKnow before your last card or draw two.",
    weekly: "Top 100 by coins won. Rank 1 takes 20,000 coins + 3 Mythics.",
    rooms: ["Hazel Nutt · 2 of 4 seats", "Robin Meadows · 1 of 2 seats"],
  },
  {
    key: "blackjack",
    title: "Blackjack",
    tag: "Beat the house",
    blurb: "Everyone plays the shared dealer. Get closer to 21 without busting.",
    weekly: "Weekly leaderboard · best coin gains",
    rooms: ["Tess T. Duck · 2 of 4 seats", "Juniper Fox · 1 of 2 seats"],
  },
];

const soloGames = [
  {
    title: "Care Den",
    tag: "New · solo",
    text: "Raise one beast: feed, explore, spar, and claim levels for one random reward.",
    icon: HeartPulse,
  },
  {
    title: "Chess",
    tag: "Solo · Easy, Normal or Hard bots",
    text: "Drag pieces or tap to move. Win 50 XP + 25 coins on Easy, 100 XP + 50 coins on Normal, or 200 XP + 100 coins on Hard.",
    icon: Dices,
    reward: "Weekly board",
  },
  {
    title: "Checkers",
    tag: "Solo · American rules · Easy, Normal or Hard",
    text: "Jumps are mandatory, chains run to the end. Win 50 XP + 25 coins on Easy, 100 XP + 50 coins on Normal, or 200 XP + 100 coins on Hard.",
    icon: Dices,
    reward: "Weekly board",
  },
  {
    title: "Beastdoku",
    tag: "Solo · endlessly replayable",
    text: "Fresh Sudoku puzzles. Easy: 200 XP + 100 coins. Normal: 400 XP + 200 coins. Ten error-check hints per puzzle.",
    icon: Dices,
    reward: "Weekly board",
  },
  {
    title: "Animal Art Quiz",
    tag: "Solo · 7 seconds per answer",
    text: "Identify standard animal cards from their artwork. Three wrong answers end a run. Correct answers earn 10 XP and 10 coins; pause and resume later.",
    icon: Sparkles,
    reward: "Weekly board",
  },
];

function StaticLink({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <a href="#" className={className} onClick={(event) => event.preventDefault()}>{children}</a>;
}

export function Current() {
  return (
    <main className="current-minigames">
      <div className="page-wrap mg mg-current">
        <header className="mg-hero">
          <div className="eyebrow">Card table · side games</div>
          <h1>Small games, <span>real stakes.</span></h1>
          <p className="subhead">YouKnow pays by remaining-card value, with coin losses for lower places. Blackjack wagers 1–1,000 coins and wins return 3× the stake. Bots fill empty seats.</p>
        </header>

        <section className="panel mg-current-room">
          <div>
            <div className="eyebrow">Your unfinished table</div>
            <h2>YouKnow · waiting lobby</h2>
            <p>Your lobby is waiting. Resume it or leave to start a different game.</p>
          </div>
          <div className="mg-actions">
            <button className="btn" type="button"><Play size={15} />Resume table</button>
            <button className="btn secondary" type="button"><LockKeyhole size={15} />Leave table</button>
          </div>
        </section>

        <div className="mg-games">
          {cardGames.map((game) => (
            <section key={game.key} className={`mg-game g-${game.key}`}>
              <div className="mg-game-top">
                <span className="mg-icon">{game.key === "youknow" ? <Layers size={18} /> : <Dices size={18} />}</span>
                <div><div className="eyebrow">{game.tag}</div><h2>{game.title}</h2></div>
              </div>
              <p>{game.blurb}</p>
              {game.key === "youknow" && (
                <>
                  <div className="mg-seg" aria-label="YouKnow mode">
                    <button className="on" type="button">Free for all</button><button type="button">2v2 teams</button>
                  </div>
                  <div className="mg-seg" aria-label="Seats">
                    <button className="on" type="button">2 seats</button><button type="button">4 seats</button>
                  </div>
                  <label className="field"><span>Your YouKnow coin stakes</span><select className="select" defaultValue="1"><option value="1">1× · normal</option><option>2× · rewards AND losses</option><option>4× · rewards AND losses</option><option>8× · requires 500 coins</option></select><small className="row-sub">Only your coins change; other players and XP are unaffected. Losses are capped at your balance.</small></label>
                  <details className="notice"><summary>YouKnow coin rules · base rewards</summary><p>Players have 10 seconds per turn; games with bots give players 60 seconds. Wild / +4: 40 coins · +2: 20 · Skip / Reverse: 10 · numbers: face value.</p><p>Winners earn the remaining-hand payout and placement bonus. XP and level-up bonuses are separate.</p></details>
                  <StaticLink className="ykl-menu-link"><Trophy size={18} /><span className="row-main"><strong>Weekly leaderboard</strong><span>{game.weekly}</span></span><ArrowRight size={15} /></StaticLink>
                </>
              )}
              {game.key === "blackjack" && (
                <>
                  <div className="mg-seg" aria-label="Seats">
                    <button className="on" type="button">2 seats</button><button type="button">4 seats</button>
                  </div>
                  <StaticLink className="mg-weekly-link"><Trophy size={16} />{game.weekly}<ArrowRight size={15} /></StaticLink>
                  <label className="field"><span>Quick Match wager (1–1,000 coins)</span><input className="input" type="number" min={1} max={1000} defaultValue={10} /><small className="row-sub">The wager is charged when the game starts. Public and private tables choose their wager inside the lobby.</small></label>
                </>
              )}
              <label className="field"><span>Quick Match search time</span><select className="select" defaultValue="120"><option value="60">60 seconds before bots fill</option><option value="90">90 seconds before bots fill</option><option value="120">120 seconds before bots fill</option><option value="180">180 seconds before bots fill</option></select><small className="row-sub">Searches for real players with the same game, mode, and seat count first. You can start with bots early or cancel.</small></label>
              <div className="mg-actions">
                <button className="btn" type="button"><Search size={15} />Quick Match · find players</button>
                <button className="btn secondary" type="button"><Globe2 size={15} />Create public room</button>
              </div>
              <div className="mg-actions">
                <button className="btn secondary" type="button"><Bot size={15} />Solo vs bots</button>
                <button className="btn secondary" type="button"><Users size={15} />Private room</button>
              </div>
              <div className="mg-public-rooms">
                <div className="eyebrow">Open {game.title} tables</div>
                {game.rooms.map((room) => <div className="mg-public-room" key={room}><span><span className="mg-open-dot" />{room}</span><button type="button">Join</button></div>)}
              </div>
            </section>
          ))}
        </div>

        <section className="mg-solo-section">
          <header className="mg-section-head">
            <div><div className="eyebrow">More ways to play</div><h2>Solo games & challenges</h2></div>
            <span className="mg-section-note"><Coins size={15} />XP and coin rewards</span>
          </header>
          <div className="mg-solo-grid">
            {soloGames.map(({ title, tag, text, icon: Icon, reward }) => (
              <StaticLink key={title} className="mg-care-link">
                <span className="mg-icon"><Icon size={18} /></span>
                <span className="row-main"><span className="eyebrow">{tag}</span><strong>{title}</strong><span>{text}</span>{reward && <span className="mg-reward-link"><Trophy size={13} />{reward}</span>}</span>
                <ArrowRight size={16} />
              </StaticLink>
            ))}
          </div>
        </section>

        <div className="mg-bottom-grid">
          <form className="mg-join panel" onSubmit={(event) => event.preventDefault()}>
            <div><div className="eyebrow">Have a code?</div><h2>Join a private table</h2><p>Enter the 16-character room code shared by your host.</p></div>
            <div className="mg-join-row"><input className="input mono" maxLength={16} placeholder="16-character code" aria-label="Room code" /><button className="btn" type="submit">Join</button></div>
          </form>
          <section className="mg-leagues panel">
            <div className="eyebrow">Monthly competition</div><h2>Minigame leagues</h2>
            <p>Build your rank in each game. Ranks reset monthly; every board has its own prizes.</p>
            <div className="mg-league-summary"><span>Chess <strong>Gold II</strong></span><span>Checkers <strong>Silver I</strong></span><span>Beastdoku <strong>Bronze III</strong></span></div>
            <button className="btn secondary" type="button"><Trophy size={15} />View monthly leagues</button>
          </section>
        </div>
        <p className="row-sub mg-odds">Care rewards, explorations and spars use server-rolled chances. <StaticLink className="text-link">Read the reward odds guide</StaticLink>.</p>
      </div>
    </main>
  );
}
