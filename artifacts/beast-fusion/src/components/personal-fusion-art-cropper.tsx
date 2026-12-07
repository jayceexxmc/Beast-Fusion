import { useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Crop, RotateCw } from 'lucide-react';
import { QuickArtDialog } from '@/components/admin-quick-art';
import { requireDb } from '@/lib/beast-db';
import { validateFusionArtFile } from '@/lib/fusion-art-file';

export function PersonalFusionArtCropper({
  name,
  sharedImagePath,
  disabled = false,
  testId,
  onSave,
}: {
  name: string;
  sharedImagePath: string;
  disabled?: boolean;
  testId: string;
  onSave: (file: File) => Promise<void>;
}) {
  const [source, setSource] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const openCropper = async () => {
    if (loading || disabled) return;
    setLoading(true);
    setError('');
    try {
      const path = sharedImagePath.startsWith('shared:')
        ? sharedImagePath.slice('shared:'.length)
        : sharedImagePath;
      if (!/^fusion-founders\/[0-9a-f]{64}[.]jpg$/.test(path)) {
        throw new Error('This card does not have shared Cloudflare fusion artwork to crop.');
      }
      const { data, error: downloadError } = await requireDb().storage.from('catalog-art').download(path);
      if (downloadError || !data) throw downloadError ?? new Error('Could not load the shared Cloudflare artwork.');
      const file = new File([data], 'cloudflare-fusion-art.jpg', { type: data.type || 'image/jpeg' });
      await validateFusionArtFile(file);
      if (active.current) setSource(file);
    } catch (cause) {
      if (active.current) setError(playerErrorMessage(cause, 'Could not open the shared artwork.'));
    } finally {
      if (active.current) setLoading(false);
    }
  };

  const closeCropper = () => setSource(null);
  return <>
    <button type="button" className="btn secondary" disabled={disabled || loading}
      onClick={() => void openCropper()} data-testid={testId}>
      {loading ? <RotateCw size={15} className="spin" /> : <Crop size={15} />}
      {loading ? 'Loading Cloudflare art…' : 'Crop Cloudflare artwork'}
    </button>
    {error && <p className="notice error" role="alert">{error}</p>}
    {source && <QuickArtDialog
      entry={{ name, category: 'Fusion' }}
      file={source}
      close={closeCropper}
      done={closeCropper}
      contextLabel="Private card crop"
      outputFormat="image/webp"
      saveLabel="Save crop to this card"
      successMessage="Your private crop is saved to this card."
      footerNote="This saves a private crop for this card only. The shared original and other players’ cards stay unchanged. Remove your personal art any time to return to the original."
      onSave={onSave}
    />}
  </>;
}

/** Opens private, already-generated Fusion Lab artwork in the shared crop UI. */
export function PrivateFusionArtCropper({
  name,
  imagePath,
  disabled = false,
  testId,
  onSave,
}: {
  name: string;
  imagePath: string;
  disabled?: boolean;
  testId: string;
  onSave: (file: File) => Promise<void>;
}) {
  const [source, setSource] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const openCropper = async () => {
    if (loading || disabled) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: downloadError } = await requireDb().storage.from('card-art').download(imagePath);
      if (downloadError || !data) throw downloadError ?? new Error('Could not load the generated artwork.');
      const fallbackType = imagePath.toLowerCase().endsWith('.png') ? 'image/png'
        : imagePath.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      const dataType = ['image/jpeg', 'image/png', 'image/webp'].includes(data.type) ? data.type : fallbackType;
      const file = new File([data], `generated-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'fusion-art'}`, {
        type: dataType,
      });
      const validated = await validateFusionArtFile(file);
      if (active.current) setSource(validated);
    } catch (cause) {
      if (active.current) setError(playerErrorMessage(cause, 'Could not open the generated artwork.'));
    } finally {
      if (active.current) setLoading(false);
    }
  };

  const closeCropper = () => setSource(null);
  return <>
    <button type="button" className="btn secondary" disabled={disabled || loading}
      onClick={() => void openCropper()} data-testid={testId}>
      {loading ? <RotateCw size={15} className="spin" /> : <Crop size={15} />}
      {loading ? 'Loading generated art…' : 'Crop generated artwork'}
    </button>
    {error && <p className="notice error" role="alert">{error}</p>}
    {source && <QuickArtDialog
      entry={{ name, category: 'Fusion' }}
      file={source}
      close={closeCropper}
      done={closeCropper}
      contextLabel="Generated fusion artwork"
      outputFormat="image/webp"
      saveLabel="Save crop to this card"
      successMessage="Your cropped artwork is saved to this fusion."
      footerNote="Saving replaces this card’s current generated image with your private crop. Cancel leaves the current artwork unchanged."
      onSave={onSave}
    />}
  </>;
}
