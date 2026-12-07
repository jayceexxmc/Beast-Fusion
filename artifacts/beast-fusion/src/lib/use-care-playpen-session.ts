import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { carePlaypenAction, type CarePlaypenResult } from '@/lib/care-db';

const HEARTBEAT_INTERVAL_MS = 20_000;

export function useCarePlaypenSession(
  open: boolean,
  cardId: string | null,
  onAward: (result: CarePlaypenResult) => void,
) {
  const [session, setSession] = useState<CarePlaypenResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const openRef = useRef(open);
  const busyRef = useRef(false);
  const lastPulseAtRef = useRef(0);
  const mountedRef = useRef(true);
  const onAwardRef = useRef(onAward);
  const pulseRef = useRef<(forced: boolean) => Promise<void>>(async () => undefined);
  openRef.current = open;
  onAwardRef.current = onAward;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const pulse = useCallback(async (forced: boolean) => {
    const sessionId = sessionIdRef.current;
    if (!sessionId || !openRef.current || busyRef.current || document.visibilityState !== 'visible') return;
    if (!forced && Date.now() - lastPulseAtRef.current < HEARTBEAT_INTERVAL_MS) return;
    busyRef.current = true;
    lastPulseAtRef.current = Date.now();
    try {
      const result = await carePlaypenAction('heartbeat', sessionId);
      if (sessionIdRef.current !== sessionId) return;
      setSession(result);
      setError(result.session_active ? null : 'This Playpen session ended. Close and reopen Playpen to continue.');
      if (result.seconds_awarded > 0 || result.cosmetic) onAwardRef.current(result);
      if (!result.session_active) sessionIdRef.current = null;
    } catch (cause) {
      if (sessionIdRef.current === sessionId) setError(playerErrorMessage(cause));
    } finally {
      if (mountedRef.current && (sessionIdRef.current === sessionId || sessionIdRef.current === null)) {
        busyRef.current = false;
      }
    }
  }, []);
  pulseRef.current = pulse;

  useEffect(() => {
    if (!open || !cardId) {
      sessionIdRef.current = null;
      setSession(null);
      setError(null);
      return;
    }

    let cancelled = false;
    const sessionId = crypto.randomUUID();
    sessionIdRef.current = sessionId;
    busyRef.current = true;
    lastPulseAtRef.current = Date.now();
    setBusy(true);
    setSession(null);
    setError(null);

    void carePlaypenAction('start', sessionId, cardId)
      .then((result) => {
        if (cancelled || sessionIdRef.current !== sessionId) return;
        setSession(result);
        setError(result.session_active ? null : 'Could not start the Playpen session. Close and try again.');
        if (result.seconds_awarded > 0 || result.cosmetic) onAwardRef.current(result);
        if (!result.session_active) sessionIdRef.current = null;
      })
      .catch((cause) => {
        if (cancelled || sessionIdRef.current !== sessionId) return;
        sessionIdRef.current = null;
        setError(playerErrorMessage(cause));
      })
      .finally(() => {
        if (mountedRef.current && (sessionIdRef.current === sessionId || sessionIdRef.current === null)) {
          busyRef.current = false;
          setBusy(false);
        }
      });

    return () => {
      cancelled = true;
      if (sessionIdRef.current === sessionId) sessionIdRef.current = null;
      void carePlaypenAction('stop', sessionId)
        .then((result) => {
          if (mountedRef.current && (result.seconds_awarded > 0 || result.cosmetic)) onAwardRef.current(result);
        })
        .catch(() => undefined);
    };
  }, [open, cardId]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => { void pulseRef.current(true); }, HEARTBEAT_INTERVAL_MS);
    const resume = () => {
      if (document.visibilityState === 'visible') void pulseRef.current(true);
    };
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [open]);

  const onActivity = useCallback(() => { void pulseRef.current(false); }, []);
  const ensureActive = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!sessionId || !openRef.current) {
      throw new Error('The Playpen session ended. Close and reopen Playpen before saving this spar.');
    }

    const waitStartedAt = Date.now();
    while (busyRef.current && sessionIdRef.current === sessionId && openRef.current) {
      if (Date.now() - waitStartedAt >= 5000) {
        throw new Error('Care Den is still syncing. Retry saving this spar in a moment.');
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
    }
    if (sessionIdRef.current !== sessionId || !openRef.current) {
      throw new Error('The Playpen session changed. Close and reopen Playpen before saving this spar.');
    }

    busyRef.current = true;
    lastPulseAtRef.current = Date.now();
    try {
      const result = await carePlaypenAction('heartbeat', sessionId);
      if (sessionIdRef.current !== sessionId) {
        throw new Error('The Playpen session changed while sparring. Reopen Playpen before trying again.');
      }
      setSession(result);
      const active = Boolean(result.session_active);
      setError(active ? null : 'This Playpen session ended. Close and reopen Playpen before sparring again.');
      if (result.seconds_awarded > 0 || result.cosmetic) onAwardRef.current(result);
      if (!active) {
        sessionIdRef.current = null;
        throw new Error('This Playpen session ended. Close and reopen Playpen before sparring again.');
      }
      return result;
    } catch (cause) {
      const message = playerErrorMessage(
        cause,
        'Could not refresh Care Den status before saving the spar. Retry saving the result.',
      );
      if (sessionIdRef.current === sessionId) setError(message);
      throw new Error(message);
    } finally {
      if (sessionIdRef.current === sessionId || sessionIdRef.current === null) {
        busyRef.current = false;
      }
    }
  }, []);

  return { session, busy, error, onActivity, ensureActive };
}
