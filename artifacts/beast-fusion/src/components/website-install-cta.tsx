import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

export function WebsiteInstallCta() {
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const appleDevice = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const readPrompt = () => setInstallPrompt(
      (window as Window & { beastFusionInstallPrompt?: InstallPrompt }).beastFusionInstallPrompt ?? null,
    );
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    setIos(appleDevice);
    setInstalled(isStandalone());
    readPrompt();
    window.addEventListener('beastfusion:installprompt', readPrompt);
    window.addEventListener('beastfusion:appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beastfusion:installprompt', readPrompt);
      window.removeEventListener('beastfusion:appinstalled', onInstalled);
    };
  }, []);

  const addShortcut = async () => {
    setMessage('');
    if (installed) {
      setMessage('This website is already added to your Home Screen.');
      return;
    }
    if (!installPrompt) {
      setMessage(ios
        ? 'In Safari, tap Share, then choose Add to Home Screen.'
        : 'Open your browser menu and choose Install or Add to Home Screen.');
      return;
    }
    try {
      await installPrompt.prompt();
      const result = await installPrompt.userChoice;
      (window as Window & { beastFusionInstallPrompt?: InstallPrompt }).beastFusionInstallPrompt = undefined;
      setInstallPrompt(null);
      if (result.outcome === 'accepted') setInstalled(true);
      else setMessage('You can add this website later from your browser menu.');
    } catch {
      setMessage('Could not open the install prompt. Try your browser menu instead.');
    }
  };

  return <section className="home-install-website" data-testid="home-install-website">
    <div>
      <div className="eyebrow">Website shortcut</div>
      <h2>Add Beast Fusion to your Home Screen</h2>
      <p>Open the website with one tap. Your account and game progress stay on this website.</p>
      {message && <p className="home-install-website__message" role="status">{message}</p>}
    </div>
    <button className="btn" type="button" onClick={() => void addShortcut()} data-testid="button-add-website-shortcut">
      <Download size={16} />{installed ? 'Added to Home Screen' : 'Add to Home Screen'}
    </button>
  </section>;
}
