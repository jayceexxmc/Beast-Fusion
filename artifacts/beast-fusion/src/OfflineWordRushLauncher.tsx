import { lazy, Suspense, useState } from 'react';
import type { OfflineSaveSlot } from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';

const OfflineWordRushPanel = lazy(() =>
  import('./OfflineWordRushPanel').then((module) => ({ default: module.OfflineWordRushPanel })),
);

export function OfflineWordRushLauncher({
  provider,
  slot,
  progressRevision,
  onProgress,
}: {
  provider: SQLiteDataProvider;
  slot: OfflineSaveSlot;
  progressRevision: number;
  onProgress: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="offline-card offline-word-rush-launcher" aria-labelledby="offline-word-rush-launch-title">
      <div className="offline-section-heading">
        <div>
          <p className="offline-eyebrow">Offline minigame</p>
          <h2 id="offline-word-rush-launch-title">Word Rush</h2>
        </div>
        <button
          className="offline-secondary"
          type="button"
          data-offline-back-control={open ? 'true' : undefined}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? 'Close' : 'Open Word Rush'}
        </button>
      </div>
      <p>Timed word search with a built-in English dictionary. Your round autosaves locally.</p>
      {open && (
        <Suspense fallback={<p className="offline-muted" role="status">Loading the local dictionary…</p>}>
          <OfflineWordRushPanel
            provider={provider}
            slot={slot}
            progressRevision={progressRevision}
            onProgress={onProgress}
          />
        </Suspense>
      )}
    </section>
  );
}
