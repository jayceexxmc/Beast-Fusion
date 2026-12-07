import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AnnouncementEmoji } from '@/lib/announcements-db';
import { Modal } from './modal';

export function EmojiPicker({ emojis, mine, onPick, onClose, postTitle }: { emojis: AnnouncementEmoji[]; mine: Set<string>; onPick: (e: AnnouncementEmoji) => void; onClose: () => void; postTitle: string }) {
  const [q, setQ] = useState('');
  const cats = useMemo(() => Array.from(new Set(emojis.map((e) => e.category))), [emojis]);
  const [cat, setCat] = useState<string>('all');
  const term = q.trim().toLowerCase();
  const list = emojis.filter((e) => (term ? e.label.toLowerCase().includes(term) || e.category.toLowerCase().includes(term) || e.emoji === term : cat === 'all' || e.category === cat));
  const groups = term || cat !== 'all' ? [[term ? 'Results' : cat, list] as const] : cats.map((c) => [c, list.filter((e) => e.category === c)] as const);
  return <Modal title="Add a reaction" onClose={onClose} testId="dialog-emoji-picker">
    <p className="row-sub ann-picker-for">Reacting to “{postTitle}”. Pick as many as you like; selected ones are marked.</p>
    <label className="ann-search"><Search size={15} aria-hidden /><span className="sr-only">Search reactions</span>
      <input data-autofocus className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, e.g. fire" data-testid="input-emoji-search" /></label>
    {!term && <div className="ann-cats" role="group" aria-label="Reaction categories">
       {['all', ...cats].map((c) => <button key={c} type="button" className={`ann-cat${cat === c ? ' on' : ''}`} aria-pressed={cat === c} onClick={() => setCat(c)} data-testid={`button-emoji-cat-${c}`}>{c === 'all' ? 'All reactions' : c}</button>)}
    </div>}
    <div className="ann-emoji-scroll">
      {list.length === 0 ? <p className="row-sub" role="status">No reactions match “{q}”.</p> : groups.map(([g, items]) => items.length > 0 && <section key={g}>
        <div className="eyebrow ann-emoji-group">{g}</div>
        <div className="ann-emoji-grid">{items.map((e) => <button key={e.emoji} type="button" className={`ann-emoji${mine.has(e.emoji) ? ' on' : ''}`} aria-pressed={mine.has(e.emoji)}
          aria-label={`${mine.has(e.emoji) ? 'Remove' : 'Add'} ${e.label} reaction`} title={e.label} onClick={() => onPick(e)} data-testid={`button-emoji-${e.label}`}>{e.emoji}</button>)}</div>
      </section>)}
    </div>
  </Modal>;
}
