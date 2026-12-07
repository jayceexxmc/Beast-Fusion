import fusionCellArt from '@/assets/fusion-cell.webp';

export function FusionCellIcon({ size = 16, className }: { size?: number; className?: string }) {
  return <img
    src={fusionCellArt}
    alt=""
    aria-hidden="true"
    draggable={false}
    className={className ? `fusion-cell-icon ${className}` : 'fusion-cell-icon'}
    width={size}
    height={size}
    style={{ width: size, height: size, objectFit: 'contain', verticalAlign: 'middle', flexShrink: 0, marginRight: 2 }}
  />;
}
