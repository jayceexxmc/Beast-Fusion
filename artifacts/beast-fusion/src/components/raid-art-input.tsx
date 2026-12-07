import { useEffect, useState } from 'react';
import { Crop, ImagePlus } from 'lucide-react';
import { ART_TYPES, VARIANT_ART_TYPES, validateArt, validateVariantArt } from '@/lib/admin-db';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { QuickArtDialog } from './admin-quick-art';
import { RaidArt } from './raid-art';

/** Crops are staged locally; only saving the raid uploads or publishes artwork. */
export function RaidArtInput({ label, required, file, setFile, existing, testId, onError, variantArt = false }: {
  label: string; required?: boolean; file: File | null; setFile: (file: File | null) => void;
  existing: string | null; testId: string; onError: (message: string) => void; variantArt?: boolean;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [original, setOriginal] = useState<File | null>(null);
  useEffect(() => {
    if (!file) { setPreview(null); setOriginal(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const choose = (chosen?: File) => {
    if (!chosen) return;
    const error = variantArt ? validateVariantArt(chosen) : validateArt(chosen);
    if (error) { onError(error); return; }
    onError('');
    if (variantArt && chosen.type !== 'image/gif' && chosen.type !== 'video/mp4') setCropSource(chosen);
    else { setOriginal(null); setFile(chosen); }
  };
  return <div className="field"><span>{label}{required ? ' (required)' : ''}</span>
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      {preview
        ? <CardArtworkMedia src={preview} path={file?.name} alt={`${label} preview`} loading="eager" style={{ width: 64, height: 64, borderRadius: 12, objectFit: 'contain' }} />
        : <RaidArt path={existing} label={label} small />}
      <label className="btn secondary" style={{ cursor: 'pointer' }} data-testid={`${testId}-button`}>
        <ImagePlus size={15} />{file || existing ? 'Replace' : 'Upload'}
        <input type="file" hidden accept={(variantArt ? VARIANT_ART_TYPES : ART_TYPES).join(',')}
          onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ''; choose(chosen); }}
          data-testid={`${testId}-input`} />
      </label>
      {variantArt && file && file.type !== 'image/gif' && file.type !== 'video/mp4' && <button type="button" className="btn secondary"
        onClick={() => setCropSource(original ?? file)} data-testid={`${testId}-crop`}><Crop size={15} />Crop &amp; zoom</button>}
      {file && <button type="button" className="btn ghost" onClick={() => { setFile(null); setOriginal(null); }} data-testid={`${testId}-clear`}>Clear</button>}
    </div>
    <p className="row-sub">{variantArt
      ? 'PNG, JPEG or WebP: crop, drag and zoom before saving. GIF and MP4 animation uploads unchanged. Up to 8 MB.'
      : 'PNG, JPEG or WebP up to 8 MB.'}</p>
    {cropSource && <QuickArtDialog entry={{ name: label, category: 'Variant' }} file={cropSource}
      close={() => setCropSource(null)} done={() => setCropSource(null)}
      onReplace={(replacement) => setCropSource(replacement)}
      onSave={async (cropped) => {
        const error = validateVariantArt(cropped);
        if (error) throw new Error(error);
        setOriginal(cropSource);
        setFile(cropped);
        onError('');
      }}
      saveLabel="Use cropped image" contextLabel="Raid variant artwork"
      footerNote="Drag to position, zoom to frame, or use Fit / Fill / Reset. This only stages the image; save the raid to upload it. Cancel keeps your previous artwork."
      successMessage="Crop ready. Save the raid to apply it." />}
  </div>;
}
