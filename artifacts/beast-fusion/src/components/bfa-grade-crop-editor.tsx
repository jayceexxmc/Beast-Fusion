import { useEffect, useState } from 'react';
import { Crop } from 'lucide-react';
import { cardDisplayArtPath } from '@/lib/card-art-display';
import { saveBfaArtCrop, useBfaArtCrop, type BfaArtCrop } from '@/lib/bfa-art-crop';
import { playerErrorMessage } from '@/lib/player-message';
import { BfaGradeSeal, type BfaGradeCardSnapshot } from './bfa-grade-seal';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import './bfa-grade-crop-editor.css';

export function BfaGradeCropEditor({ card, grade, imageUrl, testId }: {
  card: BfaGradeCardSnapshot; grade: number; imageUrl?: string | null; testId?: string;
}) {
  const { editable, crop, error, retry } = useBfaArtCrop(card.id);
  const [draft, setDraft] = useState<BfaArtCrop | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const editing = editable && draft !== null;
  useEffect(() => {
    setDraft(null);
    setMessage(null);
  }, [card.id, editable]);
  const hasArtwork = Boolean(imageUrl || cardDisplayArtPath(card));
  const save = async () => {
    if (!card.id || !draft || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await saveBfaArtCrop(card.id, draft);
      setDraft(null);
      setMessage({ text: 'BFA artwork crop saved.', error: false });
    } catch (cause) {
      setMessage({ text: playerErrorMessage(cause, 'Your crop could not be saved. Please try again.'), error: true });
    } finally { setBusy(false); }
  };
  return <div className={`bfa-crop-editor${editing ? ' is-editing' : ''}`} data-testid="bfa-crop-editor">
    <BfaGradeSeal card={card} grade={grade} large imageUrl={imageUrl} testId={testId}
      cropOverride={editing ? draft : undefined} />
    {error && hasArtwork && <div className="bfa-crop-notice" role="status">
      Could not load your BFA crop settings. <button className="btn secondary" onClick={retry} type="button">Try again</button>
    </div>}
    {editable && hasArtwork && !editing && <button className="btn secondary" type="button"
      onClick={() => { setDraft(crop ?? { x: card.crop_x ?? 50, y: card.crop_y ?? 50, zoom: 1 }); setMessage(null); }}
      data-testid="button-edit-bfa-crop"><Crop size={16} /> Crop BFA artwork</button>}
    {editing && <fieldset className="bfa-crop-controls" disabled={busy} data-testid="bfa-crop-controls">
      <legend>Adjust artwork framing</legend>
      <p>Move the artwork to keep the face in view. Only your BFA copies of this card change—not the original artwork, regular card crop, or grade.</p>
      {([
        ['x', 'Horizontal position', 0, 100, 1],
        ['y', 'Vertical position', 0, 100, 1],
        ['zoom', 'Zoom', 1, 2.5, 0.01],
      ] as const).map(([key, label, min, max, step]) => <label key={key}>
        <span>{label} <output>{key === 'zoom' ? `${draft[key].toFixed(2)}×` : `${Math.round(draft[key])}%`}</output></span>
        <input type="range" min={min} max={max} step={step} value={draft[key]} aria-label={label}
          data-testid={`input-bfa-crop-${key}`}
          onChange={event => setDraft({ ...draft, [key]: Number(event.target.value) })} />
      </label>)}
      <div className="bfa-crop-actions">
        <button className="btn secondary" type="button" onClick={() => setDraft({ x: 50, y: 50, zoom: 1 })}>Center</button>
        <button className="btn secondary" type="button" onClick={() => { setDraft(null); setMessage(null); }} data-testid="button-cancel-bfa-crop">Cancel</button>
        <button className="btn" type="button" onClick={() => void save()} data-testid="button-save-bfa-crop">{busy ? 'Saving…' : 'Save crop'}</button>
      </div>
    </fieldset>}
    {message && <p className="bfa-crop-notice" role={message.error ? 'alert' : 'status'}>{message.text}</p>}
  </div>;
}

export function BfaGradeCropButton({ card, grade }: { card: BfaGradeCardSnapshot; grade: number }) {
  if (!cardDisplayArtPath(card)) return null;
  return <Dialog>
    <DialogTrigger asChild><button className="btn secondary" type="button" data-testid={`button-open-bfa-crop-${card.id}`}>
      <Crop size={15} /> Crop BFA artwork
    </button></DialogTrigger>
    <DialogContent className="bfa-crop-dialog">
      <DialogHeader><DialogTitle>Crop BFA artwork</DialogTitle>
        <DialogDescription>Adjust how {card.name} fits inside its BFA frame.</DialogDescription></DialogHeader>
      <BfaGradeCropEditor card={card} grade={grade} />
    </DialogContent>
  </Dialog>;
}
