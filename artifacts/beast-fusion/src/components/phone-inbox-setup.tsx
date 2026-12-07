import { useEffect, useState } from 'react';
import { Bell, BellOff, Download, House } from 'lucide-react';
import { requireDb } from '@/lib/beast-db';
import './phone-inbox-setup.css';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

function decodeApplicationKey(key: string) {
  const padded = key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

export function PhoneInboxSetup({ userId }: { userId: string }) {
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    const appleDevice = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setIos(appleDevice);
    setInstalled(isStandalone());
    setPushSupported(supported);
    setPermission('Notification' in window ? Notification.permission : 'unsupported');

    const onInstallPrompt = () => setInstallPrompt(window.beastFusionInstallPrompt ?? null);
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); };
    onInstallPrompt();
    window.addEventListener('beastfusion:installprompt', onInstallPrompt);
    window.addEventListener('beastfusion:appinstalled', onInstalled);

    let active = true;
    if (supported) {
      void navigator.serviceWorker.ready.then(async (registration) => {
        const subscription = await registration.pushManager.getSubscription();
        if (!active || !subscription) return;
        const keys = subscription.toJSON().keys;
        if (!keys?.p256dh || !keys.auth) return;
        const { error } = await requireDb().rpc('bf_web_push_register', {
          p_endpoint: subscription.endpoint,
          p_p256dh: keys.p256dh,
          p_auth_secret: keys.auth,
        });
        if (error) throw error;
        if (active) setEnabled(true);
      }).catch(() => {
        if (active) setNote('Phone alerts could not be checked right now.');
      });
    }
    return () => {
      active = false;
      window.removeEventListener('beastfusion:installprompt', onInstallPrompt);
      window.removeEventListener('beastfusion:appinstalled', onInstalled);
    };
  }, [userId]);

  const install = async () => {
    setNote('');
    if (installed) {
      setNote('This website is already added to your Home Screen.');
      return;
    }
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const result = await installPrompt.userChoice;
        if (result.outcome === 'accepted') setInstalled(true);
        window.beastFusionInstallPrompt = undefined;
        setInstallPrompt(null);
      } catch {
        setNote('Could not open the install prompt. Try your browser menu instead.');
      }
      return;
    }
    setNote(ios
      ? 'Tap Share in your browser, then choose Add to Home Screen.'
      : 'Open your browser menu and choose Install or Add to Home Screen.');
  };

  const toggleAlerts = async () => {
    setBusy(true);
    setNote('');
    try {
      if (!pushSupported) {
        setNote('This browser does not support Inbox alerts. You can still add this website to your Home Screen.');
        return;
      }
      if (ios && !installed) {
        setNote('On iPhone or iPad, add Beast Fusion to your Home Screen before turning on alerts.');
        return;
      }
      if (enabled) {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const { error } = await requireDb().rpc('bf_web_push_unregister', { p_endpoint: subscription.endpoint });
          if (error) throw error;
          await subscription.unsubscribe();
        }
        setEnabled(false);
        setNote('Inbox alerts are off for this device.');
        return;
      }

      const currentPermission = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
      setPermission(currentPermission);
      if (currentPermission !== 'granted') {
        setNote(currentPermission === 'denied'
          ? 'Notifications are blocked in your browser settings.'
          : 'Allow notifications in the prompt to turn on Inbox alerts.');
        return;
      }

      const response = await fetch(`${import.meta.env.BASE_URL}api/beast/push/vapid-public-key`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Push setup is unavailable.');
      const { public_key: publicKey } = await response.json() as { public_key?: string };
      if (!publicKey) throw new Error('Push setup is unavailable.');
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription()
        ?? await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationKey(publicKey),
        });
      const keys = subscription.toJSON().keys;
      if (!keys?.p256dh || !keys.auth) throw new Error('Could not set up Inbox alerts.');
      const { error } = await requireDb().rpc('bf_web_push_register', {
        p_endpoint: subscription.endpoint,
        p_p256dh: keys.p256dh,
        p_auth_secret: keys.auth,
      });
      if (error) throw error;
      setEnabled(true);
      setNote('Inbox alerts are on for this device.');
    } catch {
    setNote('Could not update Inbox alerts. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return <section className="inbox-phone-setup" aria-label="Website shortcut and Inbox alerts" data-testid="panel-inbox-phone-setup">
    <div className="inbox-phone-setup__copy">
      <div className="inbox-phone-setup__title"><House size={18} /><h2>Add Beast Fusion to your Home Screen</h2></div>
      <p>Add this website for one-tap access, then turn on Inbox alerts for new messages.</p>
      {ios && !installed && <p className="inbox-phone-setup__hint">On iPhone or iPad, use Share → Add to Home Screen first.</p>}
      {permission === 'denied' && <p className="inbox-phone-setup__hint">Notifications are blocked in your browser settings. Change that setting to allow alerts.</p>}
      {!pushSupported && <p className="inbox-phone-setup__hint">This browser does not support Inbox alerts, but you can still add this website to your Home Screen.</p>}
      {note && <p className="inbox-phone-setup__note" role="status">{note}</p>}
    </div>
    <div className="inbox-phone-setup__actions">
      <button type="button" className="btn secondary" onClick={() => void install()} data-testid="button-install-beast-fusion">
        <Download size={15} />{installed ? 'Added to Home Screen' : 'Add website shortcut'}
      </button>
      {pushSupported && <button type="button" className="btn secondary" disabled={busy}
        onClick={() => void toggleAlerts()} data-testid="button-toggle-inbox-phone-alerts">
        {enabled ? <BellOff size={15} /> : <Bell size={15} />}
        {busy ? 'Saving…' : enabled ? 'Turn off alerts' : 'Turn on alerts'}
      </button>}
    </div>
  </section>;
}
