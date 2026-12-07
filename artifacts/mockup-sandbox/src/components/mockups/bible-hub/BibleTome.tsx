import { Current } from './Current';
import './bible-tome.css';

/**
 * A fantasy-tome presentation of the Bible Hub fixture.
 * Current remains the source of truth for every control and reading behavior.
 */
export function BibleTome() {
  return (
    <main className="bible-tome">
      <div className="bible-tome-forest" aria-hidden="true">
        <span className="bible-tome-moon" />
        <span className="bible-tome-lantern lantern-left" />
        <span className="bible-tome-lantern lantern-right" />
        <span className="bible-tome-bough bough-left" />
        <span className="bible-tome-bough bough-right" />
      </div>
      <div className="bible-tome-frame">
        <div className="bible-tome-book">
          <span className="bible-tome-bookmark" aria-hidden="true" />
          <Current />
        </div>
        <footer className="bible-tome-footer">
          <span>THE WAYFARER’S SCRIPTURE</span>
          <span>KEEP THE LANTERN LIT</span>
        </footer>
      </div>
    </main>
  );
}
