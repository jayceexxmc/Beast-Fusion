import { useEffect, useRef, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArenaCard } from './online';
import { ArenaObjective } from '@/components/arena-objective';
import { ArenaAudioControls } from '@/components/arena-audio';
import { BattlePoints } from '@/components/battle-points';
import { ARENA_REVEAL_MS, cardPointParts, cardPointPreview, type PointPart } from '@/lib/arena-scoring';
import type { CardRecord, ElementType } from '@/lib/beast-db';
import { practiceChallenges } from '@/lib/arena-practice-challenges';
type PracticeCard = { id: string; name: string; element: ElementType; secondary_element?: ElementType | null; tertiary_element?: ElementType | null; power: number; category: string; rarity: string; image_path: string | null };
type Reveal = { yours: PracticeCard; theirs: PracticeCard; you: number; bot: number; yourParts: PointPart[]; botParts: PointPart[] };
const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
function practiceDeck(cards: CardRecord[]): PracticeCard[] {
  const samples: PracticeCard[] = Array.from({ length: 12 }, (_, i) => ({
    id: `training-${i}`, name: ['Training Hawk', 'Training Otter', 'Training Bear', 'Training Skyfin', 'Training Stonewing', 'Training Riverfox'][i % 6],
    element: ELEMENTS[i % 3], secondary_element: i % 3 === 0 ? ELEMENTS[(i + 1) % 3] : null,
    tertiary_element: i === 9 ? 'Earth' : null, power: i % 11, category: i % 3 === 0 ? 'Fusion' : 'Animal',
    rarity: i === 9 ? 'mythical' : i % 2 ? 'rare' : 'common', image_path: null,
  }));
  return [...cards.slice(0, 12).map(card => ({ ...card, rarity: card.rarity || 'common' })), ...samples].slice(0, 12);
}
const COACH = [
  'Select one card to match as many of this turn’s objectives as possible and earn more points than your opponent. Next turn is randomized and may repeat an objective. Highest/Lowest Power compares your card with your opponents: if they beat your Power, you lose only that Power point. Exact Power instead shows three numbers; every card matching one of those numbers earns the point, regardless of opposing Power. Element points are independent.',
  'You begin with five cards. On every later turn, you draw only ONE new card. Played cards leave your hand, so save useful choices when you can. Your hand now includes this turn’s new draw.',
  'Fusion animals can match two—and sometimes three—elements. They are flexible choices, but Simple Mode objectives sometimes award a bonus to non-fusion animals. Diversify your deck rather than filling every slot with fusions.',
  'Mythic cards always earn +1 in Casual and Simple Mode. Matching an element earns +2 per element, including both elements on dual-element turns. Power objectives earn +1: match one of three Exact Power targets, or win/tie a Highest/Lowest comparison. Only Simple Mode adds a Fusion/non-fusion category bonus.',
  'Be ready! The final turn is always worth double points! This is turn 5: consider which card you want to keep for the final turn. Objectives can repeat, but you cannot know the next random objective.',
  'Final turn: ALL scoring objectives are doubled. Each matching element earns +4, and Power, Mythic and Simple Mode category bonuses each earn +2 when they qualify.',
];
export function ArenaTutorial({ cards }: { cards: CardRecord[] }) {
  const ranked = new URLSearchParams(useSearch()).get('ranked') === '1';
  const practiceId = useRef(crypto.randomUUID());
  const [deck, setDeck] = useState(() => practiceDeck(cards));
  const [usingOwnedCards, setUsingOwnedCards] = useState(cards.length > 0);
  const [schedule] = useState(() => practiceChallenges(ranked));
  const [turn, setTurn] = useState(0), [hand, setHand] = useState(() => deck.slice(0, 5));
  const [selected, setSelected] = useState<string | null>(null), [reveal, setReveal] = useState<Reveal | null>(null);
  const [scores, setScores] = useState([0, 0]), [done, setDone] = useState(false), [canContinue, setCanContinue] = useState(false);
  useEffect(() => {
    setCanContinue(false);
    if (!reveal) return;
    const timer = window.setTimeout(() => setCanContinue(true), ARENA_REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [reveal]);
  const challenge = schedule[turn];
  function play() {
    const yours = hand.find(card => card.id === selected);
    if (!yours || reveal || done) return;
    const theirs = deck[(turn * 3 + 2) % deck.length];
    const yourParts = cardPointParts(yours, challenge, turn + 1, [theirs]);
    const botParts = cardPointParts(theirs, challenge, turn + 1, [yours]);
    const you = yourParts.reduce((n, part) => n + part.points, 0), bot = botParts.reduce((n, part) => n + part.points, 0);
    setReveal({ yours, theirs, you, bot, yourParts, botParts }); setScores(old => [old[0] + you, old[1] + bot]);
    setHand(old => old.filter(card => card.id !== selected));
  }
  useEffect(() => {
    // A direct route can mount before the collection arrives. Never replace a
    // hand once the player has selected or played a practice card.
    if (!usingOwnedCards && cards.length && turn === 0 && !selected && !reveal) {
      const ownedDeck = practiceDeck(cards);
      setDeck(ownedDeck); setHand(ownedDeck.slice(0, 5)); setUsingOwnedCards(true);
    }
  }, [cards, usingOwnedCards, turn, selected, reveal]);
  function next() {
    if (!canContinue) return;
    if (turn === 5) { setDone(true); return; }
    setHand(old => [...old, deck[5 + turn]]); setTurn(old => old + 1); setReveal(null); setSelected(null);
  }
  return <div className="page-wrap arena-practice" data-testid="arena-tutorial">
    <Link className="btn secondary" href={ranked ? '/simple-mode' : '/play'}>Back to {ranked ? 'Simple Mode' : 'Battle'}</Link>
    <h1>{ranked ? 'Simple Mode tutorial' : 'Battle Arena tutorial'}</h1>
    <p className="subhead">Playable {ranked ? 'Simple Mode' : 'Casual'} practice · sample cards fill any empty roster slots · no rewards, losses or standings changes.</p>
    <ArenaAudioControls gameKey={`practice:${practiceId.current}`} active={!done} won={done && scores[0] > scores[1]} revealKey={reveal ? `practice-${turn}` : undefined} cards={reveal ? [reveal.yours, reveal.theirs] : []} />
    {done ? <section className="arena-coach"><h2>Practice complete!</h2><p>You {scores[0]} · Practice opponent {scores[1]}. You are ready to build your deck and play a real match.</p><Link className="btn" href="/decks">Build your deck</Link> <Link className="btn secondary" href={ranked ? '/simple-mode' : '/play'}>Choose a match</Link></section> : <>
      <section className="arena-coach" aria-live="polite"><h2 data-testid="tutorial-turn">Turn {turn + 1} of 6{turn === 5 ? ' · double points' : ''}</h2><p>{COACH[turn]}</p></section>
      <ArenaObjective challenge={challenge} multiplier={turn === 5 ? 2 : 1} heading="Practice objectives" />
      <p className="pill">You: {scores[0]} · Practice opponent: {scores[1]}</p>
      {reveal ? <div className="arena-practice-hand" aria-live="polite">
        <ArenaCard card={reveal.yours} footer={<><span>You</span><BattlePoints awarded={reveal.you} parts={reveal.yourParts} /></>} />
        <ArenaCard card={reveal.theirs} footer={<><span>Practice opponent</span><BattlePoints awarded={reveal.bot} parts={reveal.botParts} /></>} />
      </div> : <div className="arena-practice-hand">{hand.map(card => <ArenaCard key={card.id} card={card} selected={selected === card.id} onClick={() => setSelected(card.id)} footer={<span>{cardPointPreview(card, challenge, turn + 1).text}</span>} />)}</div>}
      <div className="arena-practice-actions">{reveal
        ? <button type="button" className="btn" data-testid="tutorial-next" disabled={!canContinue} onClick={next}>{canContinue ? turn === 5 ? 'Finish tutorial' : 'Next turn · draw 1 card' : 'Review the points…'}</button>
        : <button type="button" className="btn" data-testid="tutorial-play" disabled={!selected} onClick={play}>Play selected card</button>}
        <span className="row-sub">No turn deadline. Take your time.</span>
      </div>
    </>}
  </div>;
}
