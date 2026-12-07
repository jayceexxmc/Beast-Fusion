// Isolated component test only; this is not a route or an authentication bypass.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BibleFullscreen } from '../src/components/bible-fullscreen';
// Bundled as text by the test runner.
import css from '../src/pages/bible.css';
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
function Harness() {
  const [chapter, setChapter] = useState(1);
  const [count, setCount] = useState(0);
  return <div className="bible-page" style={{ transform: 'translateY(0)', padding: 20 }}>
    <button data-testid="outside-control">Outside reader</button>
    <p data-testid="persistent-counter">Parent state: {count}</p>
    <BibleFullscreen title={`Genesis ${chapter}`}
      previous={chapter > 1 ? () => setChapter(chapter - 1) : undefined}
      next={chapter < 3 ? () => setChapter(chapter + 1) : undefined}>
      <article className="bible-card bible-reading">
        <h1 data-testid="chapter">Genesis {chapter}</h1>
        <div className="bible-verses">{Array.from({length: 35}, (_, n) => <p className="bible-verse" key={n}><span className="bible-verse-num">{n + 1}</span><span>Reading fixture: readable text for scrolling and viewport checks.</span></p>)}</div>
        <button data-testid="counter" onClick={() => setCount(count + 1)}>Update parent state</button>
      </article>
    </BibleFullscreen>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
