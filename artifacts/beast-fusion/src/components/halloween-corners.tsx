import jackOLantern from '@/assets/halloween-jack-o-lantern.webp';
import './halloween-corners.css';

export function HalloweenCorners() {
  return <div className="halloween-corners" aria-hidden="true">
    {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map((corner) =>
      <img key={corner} className={`halloween-corner ${corner}`} src={jackOLantern} alt="" draggable={false} />,
    )}
  </div>;
}
