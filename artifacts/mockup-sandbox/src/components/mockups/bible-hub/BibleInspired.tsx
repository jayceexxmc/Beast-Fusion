import { Current } from './Current';
import './bible-inspired.css';

/**
 * A woodland-framed presentation of the existing Bible Hub fixture.
 * All reading and reward behavior remains owned by Current.
 */
export function BibleInspired() {
  return (
    <main className="bible-inspired">
      <div className="bible-inspired-world" aria-hidden="true">
        <span className="bible-inspired-moon" />
        <span className="bible-inspired-firefly firefly-one" />
        <span className="bible-inspired-firefly firefly-two" />
        <span className="bible-inspired-firefly firefly-three" />
        <span className="bible-inspired-leaf leaf-one" />
        <span className="bible-inspired-leaf leaf-two" />
        <span className="bible-inspired-leaf leaf-three" />
      </div>
      <div className="bible-inspired-frame">
        <div className="bible-inspired-inner">
          <Current />
          <footer className="bible-inspired-footer">
            <span>BEAST FUSION · BIBLE HUB</span>
            <span>READ AT YOUR OWN PACE</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
