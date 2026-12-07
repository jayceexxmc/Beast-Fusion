import { useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Crop } from 'lucide-react';
import { QuickArtDialog } from '@/components/admin-quick-art';
import { FUSION_ART_ACCEPT, validateFusionArtFile } from '@/lib/fusion-art-file';

/** Crop locally; only the approved square enters the existing private fusion draft. */
export function FusionArtPicker({ file, name, disabled, onChange, onError }: {
  file: File | null;
  name: string;
  disabled: boolean;
  onChange: (file: File) => void;
  onError: (message: string) => void;
}) {
  const [pending, setPending] = useState<File | null>(null);
  const original = useRef<{ approved: File; source: File } | null>(null);
  const selection = useRef(0);
  const active = useRef(true);
  const locked = useRef(disabled); locked.current = disabled;
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; selection.current++; };
  }, []);

  const select = async (candidate?: File) => {
    if (!candidate || locked.current) return;
    const request = ++selection.current;
    try {
      const validated = await validateFusionArtFile(candidate);
      if (request === selection.current && !locked.current) setPending(validated);
    } catch (error) {
      if (request === selection.current && !locked.current) {
        onError(playerErrorMessage(error, 'Could not open this image.'));
      }
    }
  };
  const close = () => { selection.current++; setPending(null); };

  return <>
    <input className="input" disabled={disabled} type="file" accept={FUSION_ART_ACCEPT}
      onChange={event => {
        const chosen = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        void select(chosen);
      }} data-testid="input-fusion-art" />
    <p className="row-sub" style={{ margin: '7px 0' }}>Choose an image, then crop, drag and zoom before using it.</p>
    {file && <button type="button" className="btn secondary" disabled={disabled}
      onClick={() => setPending(original.current?.approved === file ? original.current.source : file)}
      data-testid="button-fusion-art-crop"><Crop size={16} />Adjust crop</button>}
    {pending && <QuickArtDialog
      entry={{ name: name.trim() || 'your fusion', category: 'Fusion' }}
      file={pending}
      contextLabel="Fusion artwork"
      close={close}
      done={close}
      outputFormat="image/webp"
      saveLabel="Use cropped image"
      footerNote="Your crop is saved as a square image in your private Fusion Lab draft. Nothing is uploaded and no materials are spent until you create the fusion. Cancel keeps your previous artwork."
      onSave={async cropped => {
        if (!active.current) throw new Error('This Fusion Lab draft is no longer open.');
        if (locked.current) throw new Error('Finish the current fusion save before changing its artwork.');
        const approved = new File([cropped], 'fusion-art.webp', { type: cropped.type });
        onChange(approved);
        original.current = { approved, source: pending };
      }}
    />}
  </>;
}
