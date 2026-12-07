import { useState } from 'react';
import { Flag, Send } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  submitCardArtReport,
  type CardArtReportCard,
} from '@/lib/card-art-report-db';
import './card-art-report.css';

export function CardArtReportButton({
  card,
  testId = 'button-report-card-art',
}: {
  card: CardArtReportCard;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [requestId, setRequestId] = useState('');
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const [error, setError] = useState('');

  if (!card.shared_image_path && !card.image_path) return null;

  const beginReport = () => {
    setError('');
    setReason('');
    setRequestId(crypto.randomUUID());
    setOpen(true);
  };

  const submit = async () => {
    if (busy || !requestId) return;
    setBusy(true);
    setError('');
    try {
      await submitCardArtReport(card, reason, requestId);
      setReported(true);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The art report could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  return <>
    <div className="card-art-report">
      <button
        type="button"
        className="card-art-report-trigger"
        onClick={beginReport}
        disabled={reported}
        aria-label={reported ? `Artwork reported for ${card.name}` : `Report art for ${card.name}`}
        data-testid={testId}
      >
        <Flag size={15} aria-hidden="true" />
        {reported ? 'Art Reported' : 'Report Art'}
      </button>
      {reported && <span className="card-art-report-confirmation" role="status">Admins were notified.</span>}
    </div>
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <DialogContent className="card-art-report-dialog" data-testid="dialog-report-card-art">
        <DialogHeader>
          <DialogTitle>Report this artwork?</DialogTitle>
          <DialogDescription>
            This sends {card.name}’s card details to every admin’s Inbox for review. Reports are limited to reduce spam.
          </DialogDescription>
        </DialogHeader>
        <label className="card-art-report-reason">
          <span>What should admins check? <small>Optional</small></span>
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value.slice(0, 500))}
            maxLength={500}
            rows={3}
            placeholder="Describe the issue with this art"
            disabled={busy}
            data-testid="textarea-report-card-art-reason"
          />
        </label>
        {error && <p className="card-art-report-error" role="alert" data-testid="error-report-card-art">{error}</p>}
        <div className="card-art-report-actions">
          <button type="button" className="btn secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
          <button type="button" className="btn card-art-report-submit" onClick={() => void submit()} disabled={busy} data-testid="button-submit-card-art-report">
            <Send size={14} aria-hidden="true" />{busy ? 'Sending…' : 'Send report'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
