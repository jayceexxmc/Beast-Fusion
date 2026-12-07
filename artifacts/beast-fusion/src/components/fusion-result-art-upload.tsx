import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { QuickArtDialog } from '@/components/admin-quick-art';
import { playerErrorMessage } from '@/lib/player-message';
import { FUSION_ART_ACCEPT, validateFusionArtFile } from '@/lib/fusion-art-file';

export function FusionResultArtUpload({
  name,
  disabled = false,
  testId,
  onSave,
}: {
  name: string;
  disabled?: boolean;
  testId: string;
  onSave: (file: File) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [source, setSource] = useState<File | null>(null);
  const [error, setError] = useState('');
  const active = useRef(true);
  const selection = useRef(0);
  const locked = useRef(disabled);
  locked.current = disabled;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      selection.current += 1;
    };
  }, []);

  const selectImage = async (file?: File) => {
    if (!file || locked.current) return;
    const request = ++selection.current;
    setError('');
    try {
      const validated = await validateFusionArtFile(file);
      if (active.current && request === selection.current && !locked.current) setSource(validated);
    } catch (cause) {
      if (active.current && request === selection.current && !locked.current) {
        setError(playerErrorMessage(cause, 'Could not open this image.'));
      }
    }
  };
  const closeCropper = () => setSource(null);

  return <div className="fusion-result-art-upload">
    <input
      ref={inputRef}
      type="file"
      accept={FUSION_ART_ACCEPT}
      disabled={disabled}
      hidden
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        void selectImage(file);
      }}
      data-testid={`${testId}-input`}
    />
    <button
      type="button"
      className="btn secondary"
      disabled={disabled}
      onClick={() => inputRef.current?.click()}
      data-testid={testId}
    >
      <Upload size={15} />Upload artwork
    </button>
    {error && <p className="notice error" role="alert">{error}</p>}
    {source && <QuickArtDialog
      entry={{ name, category: 'Fusion' }}
      file={source}
      contextLabel="Private fusion artwork"
      close={closeCropper}
      done={closeCropper}
      outputFormat="image/webp"
      saveLabel="Save artwork"
      successMessage="Private artwork saved to this fusion."
      footerNote="This upload stays private to your fusion and does not change shared artwork."
      onSave={onSave}
    />}
  </div>;
}
