import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { Pause, Sparkles } from 'lucide-react';
import {
  cardEffectsEnabled,
  saveCardEffectsPreference,
  subscribeCardEffectsPreference,
} from '@/lib/card-effects-preference';
import './card-effects-preference.css';

const CardEffectsContext = createContext(true);
const serverSnapshot = () => true;

export function CardEffectsProvider({ children }: { children: ReactNode }) {
  const enabled = useSyncExternalStore(subscribeCardEffectsPreference, cardEffectsEnabled, serverSnapshot);
  return <CardEffectsContext.Provider value={enabled}>{children}</CardEffectsContext.Provider>;
}

export function useCardEffectsEnabled() {
  return useContext(CardEffectsContext);
}

export function CardEffectsToggle() {
  const enabled = useCardEffectsEnabled();
  return <div className="card-effects-toggle-group">
    <button
      type="button"
      className="btn secondary"
      aria-label="Animated card effects"
      aria-pressed={enabled}
      title={enabled
        ? 'Turn off decorative card animations for smoother scrolling. Saved on this device.'
        : 'Decorative card effects are off on this device. Press to turn them back on.'}
      onClick={() => saveCardEffectsPreference(!enabled)}
      data-testid="button-card-effects-toggle"
    >
      {enabled ? <Sparkles size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
      Card effects: {enabled ? 'On' : 'Off'}
    </button>
  </div>;
}
