import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Sparkles, Wind } from 'lucide-react';
import { applyMotionPreference, initializeMotionPreference, motionPreferenceStorageKey, saveMotionPreference, savedMotionPreference, type MotionPreference } from '@/lib/motion-preference';
import { forceDarkTheme } from '@/lib/website-theme';

type ThemeContextValue = { motion: MotionPreference; setMotion: (motion: MotionPreference) => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);
const motionKey = motionPreferenceStorageKey();
// Run before mounting React; the HTML also starts dark to prevent a light flash.
export function initializeTheme() { forceDarkTheme(); initializeMotionPreference(); }

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [motion, updateMotion] = useState<MotionPreference>(savedMotionPreference);
  useEffect(() => {
    forceDarkTheme();
    const storage = (event: StorageEvent) => {
      if (event.key === motionKey || event.key === null) {
        const next = savedMotionPreference();
        updateMotion(next);
        applyMotionPreference(next);
      }
    };
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, []);
  const setMotion = useCallback((next: MotionPreference) => {
    saveMotionPreference(next);
    updateMotion(next);
  }, []);
  return <ThemeContext.Provider value={{ motion, setMotion }}>{children}</ThemeContext.Provider>;
}
function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('Theme controls require ThemeProvider');
  return value;
}
export function ThemeSettings() {
  const { motion, setMotion } = useTheme();
  return <section className="panel theme-settings" style={{ marginBottom: 18 }} aria-labelledby="theme-heading">
    <div className="eyebrow">Appearance</div><h2 id="theme-heading">Animation effects</h2>
    <p className="row-sub">Choose whether card, cosmetic, and game animations play on this device. This app setting overrides your device’s motion preference.</p>
    <div className="theme-options" role="group" aria-label="Animation effects">
      <button type="button" className="btn secondary" aria-pressed={motion === 'full'} onClick={() => setMotion('full')} data-testid="button-motion-full"><Sparkles size={16} aria-hidden="true" />Full effects</button>
      <button type="button" className="btn secondary" aria-pressed={motion === 'reduced'} onClick={() => setMotion('reduced')} data-testid="button-motion-reduced"><Wind size={16} aria-hidden="true" />Reduce motion</button>
    </div>
  </section>;
}
