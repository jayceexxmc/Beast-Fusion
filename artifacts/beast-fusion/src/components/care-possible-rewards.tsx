import { FusionCellIcon } from '@/components/fusion-cell-icon';

export function CarePossibleRewards({ title = 'Possible rewards', rewards, note }: {
  title?: string;
  rewards: string[];
  note?: string;
}) {
  return <div className="care-possible-rewards" data-care-reward-info>
    <span className="eyebrow">{title}</span>
    <p>{rewards.length ? [...new Set(rewards)].map((reward, index, items) => <span key={reward}>{reward === 'Fusion Cells' && <FusionCellIcon size={14} />} {reward}{index < items.length - 1 ? ' · ' : ''}</span>) : 'No rewards are available right now.'}</p>
    {note && <small>{note}</small>}
  </div>;
}
