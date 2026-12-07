import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Maximize, Minimize, Minus, Move, Plus, RotateCcw, X } from 'lucide-react';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import type { Rarity } from '@/lib/beast-db';
import { adminSetArt, discardFreshUpload, uploadSharedArt, validateArt, type AdminCatalogEntry } from '@/lib/admin-db';
import { ComplexAbilityPicker } from '@/components/complex-ability-picker';
import { COMPLEX_ABILITIES, type ComplexCardAbilityId } from '@/lib/complex-mode/rules';
import { clampCrop, drawRect, fillCrop, fitCrop, minZoom, MAX_ZOOM, rasterizeCrop, type CropState } from '@/lib/admin-art-crop';
import './admin-quick-art.css';

/** Paintbrush over a framed canvas. */
export function BrushFrameIcon({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <rect x="2.5" y="4.5" width="14" height="14" rx="2" />
    <path d="M5 16l3.5-4 2.5 2.5 2-2 1.5 1.5" />
    <circle cx="7.5" cy="8.5" r="1.2" />
    <path d="M21.5 2.5l-6.2 7.6" />
    <path d="M15.3 10.1c-1.3-.2-2.4.8-2.3 2.1.1 1-.6 1.6-1.3 1.8 1.6 1 3.8.5 4.3-1.2.3-1 .1-2-.7-2.7z" fill="currentColor" />
  </svg>;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const RARITY_OPTIONS: { value: Rarity; label: string }[] = [
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'epic', label: 'Epic' },
  { value: 'legendary', label: 'Legendary' },
  { value: 'mythical', label: 'Mythical' },
];

export function QuickArtDialog({ entry, file, close, done, onSave, onSkip, onReplace, outputFormat = 'image/png', stepLabel, saveLabel, footerNote, successMessage, allowRarityChange, initialRarity, allowAbilityChange, initialAbilityId, contextLabel = 'Shared art', dialogTitle }: {
  entry: Pick<AdminCatalogEntry, 'name' | 'category'> & Partial<Pick<AdminCatalogEntry, 'identity'>>;
  file: File;
  close: () => void;
  done: (msg: string) => void;
  onSave?: (file: File, rarity?: Rarity, abilityId?: ComplexCardAbilityId) => Promise<void>;
  onSkip?: () => void;
  onReplace?: (file: File) => void;
  outputFormat?: 'image/png' | 'image/webp';
  stepLabel?: string;
  saveLabel?: string;
  footerNote?: string;
  successMessage?: string;
  allowRarityChange?: boolean;
  initialRarity?: Rarity;
  allowAbilityChange?: boolean;
  initialAbilityId?: string | null;
  contextLabel?: string;
  dialogTitle?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [decodeError, setDecodeError] = useState('');
  const [crop, setCrop] = useState<CropState>(fillCrop());
  const [selectedRarity, setSelectedRarity] = useState<Rarity>(initialRarity ?? 'common');
  const [selectedAbilityId, setSelectedAbilityId] = useState<ComplexCardAbilityId>(
    initialAbilityId === 'none' ? 'none' : COMPLEX_ABILITIES.find((ability) => ability.id === initialAbilityId)?.id ?? COMPLEX_ABILITIES[0].id,
  );
  const [side, setSide] = useState(0);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const replacementRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);
  const busyRef = useRef(false); busyRef.current = busy;
  const closeRef = useRef(close); closeRef.current = close;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => lockPageScroll(), []);

  useEffect(() => {
    const url = URL.createObjectURL(file); setSrc(url); setImg(null); setDecodeError('');
    const im = new Image(); let live = true;
    im.src = url;
    im.decode().then(() => {
      if (!live) return;
      if (!im.naturalWidth || !im.naturalHeight) throw new Error('empty');
      setImg(im); setCrop(fillCrop());
    }).catch(() => { if (live) setDecodeError('This image could not be read. It may be damaged or not a real PNG, JPEG or WebP.'); });
    return () => { live = false; URL.revokeObjectURL(url); };
  }, [file]);
  useEffect(() => { setSelectedRarity(initialRarity ?? 'common'); }, [file, initialRarity]);
  useEffect(() => {
    setSelectedAbilityId(initialAbilityId === 'none' ? 'none' : COMPLEX_ABILITIES.find((ability) => ability.id === initialAbilityId)?.id ?? COMPLEX_ABILITIES[0].id);
  }, [file, initialAbilityId]);

  useEffect(() => {
    const el = frameRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setSide(el.clientWidth)); ro.observe(el); setSide(el.clientWidth);
    return () => ro.disconnect();
  }, [img]);

  const tryClose = useCallback(() => { if (!busyRef.current) closeRef.current(); }, []);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); tryClose(); return; }
      if (e.key === 'Tab' && panelRef.current) {
        const f = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]')];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); prev?.focus?.({ preventScroll: true }); };
  }, [tryClose]);

  const w = img?.naturalWidth ?? 1, h = img?.naturalHeight ?? 1;
  const lo = minZoom(w, h);
  const set = (s: CropState) => setCrop(clampCrop(s, w, h));
  const zoomBy = (f: number) => set({ ...crop, zoom: crop.zoom * f });

  const onDown = (e: React.PointerEvent) => {
    if (!img || busy) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: crop.ox, oy: crop.oy }; setDragging(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || d.id !== e.pointerId || !side) return;
    set({ zoom: crop.zoom, ox: d.ox + (e.clientX - d.x) / side, oy: d.oy + (e.clientY - d.y) / side });
  };
  const onUp = (e: React.PointerEvent) => { if (drag.current?.id === e.pointerId) { drag.current = null; setDragging(false); } };
  const onKeyFrame = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (m[e.key]) { e.preventDefault(); set({ ...crop, ox: crop.ox + m[e.key][0], oy: crop.oy + m[e.key][1] }); }
  };

  const save = async () => {
    if (!img || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    let uploaded: string | null = null;
    try {
      const out = await rasterizeCrop(img, crop, undefined, outputFormat);
      if (onSave) {
        await onSave(out, allowRarityChange ? selectedRarity : undefined, allowAbilityChange ? selectedAbilityId : undefined);
      } else {
        if (!entry.identity) throw new Error('Choose a catalog card before saving shared art.');
        uploaded = await uploadSharedArt(out);
        await adminSetArt(entry.identity, uploaded);
        uploaded = null;
      }
      if (mounted.current) { setBusy(false); busyRef.current = false; }
      done(successMessage ?? `New shared art saved for ${entry.name}.`);
    } catch (e) {
      if (uploaded) await discardFreshUpload(uploaded);
      if (mounted.current) { busyRef.current = false; setError(errText(e)); setBusy(false); }
    }
  };

  const r = img && side ? drawRect(crop, w, h, side) : null;
  const pct = Math.round(crop.zoom * 100);
  return createPortal(<div className="qa-backdrop" onClick={tryClose} data-testid="dialog-quick-art-backdrop">
    <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="qa-title" aria-busy={busy} className="panel qa-panel" onClick={(e) => e.stopPropagation()} data-testid="dialog-quick-art">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}>
        <div><div className="eyebrow">{contextLabel} · {entry.category}{stepLabel ? ` · ${stepLabel}` : ''}</div><h2 id="qa-title" style={{ margin: '6px 0 4px' }}>{dialogTitle ?? `New art for ${entry.name}`}</h2><p className="qa-meta" style={{ margin: '0 0 12px' }}>{file.name} · {(file.size / 1048576).toFixed(2)} MB{img ? ` · ${w}×${h}` : ''}</p></div>
         <button type="button" className="btn secondary" style={{ minHeight: 40, padding: '7px 10px' }} disabled={busy} onClick={tryClose} aria-label="Back to previous screen" data-testid="button-quick-art-close"><ArrowLeft size={15} />Back</button>
      </div>
      {onReplace && <div style={{ marginBottom: 12 }}>
        <input ref={replacementRef} type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} data-testid="input-quick-art-replacement" onChange={(event) => {
          const replacement = event.currentTarget.files?.[0]; event.currentTarget.value = '';
          if (!replacement || busyRef.current) return;
          const validation = validateArt(replacement);
          if (validation) { setError(validation); return; }
          try { setError(''); onReplace(replacement); } catch (cause) { setError(errText(cause)); }
        }} />
        <button type="button" className="btn secondary" disabled={busy} onClick={() => replacementRef.current?.click()} data-testid="button-quick-art-replace">Upload replacement image</button>
        <p className="row-sub" style={{ margin: '6px 0 0' }}>PNG, JPG or WebP, up to 8 MB. Upload only art you own or have permission to use. Nothing saves until you approve it.</p>
      </div>}
      {decodeError ? <div className="notice error" role="alert" data-testid="error-quick-art-decode">{decodeError}</div> : <>
        <div ref={frameRef} className={`qa-frame ${dragging ? 'dragging' : ''}`} tabIndex={0} role="img" aria-label={`Crop preview. Drag or use arrow keys to reposition. Zoom ${pct}%.`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKeyFrame} data-testid="preview-quick-art">
          {r && src ? <img src={src} alt="" draggable={false} style={{ left: r.x, top: r.y, width: r.w, height: r.h }} data-testid="img-quick-art-preview" /> : <div className="loading-shimmer" style={{ position: 'absolute', inset: 0 }} />}
        </div>
        <p className="row-sub" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '8px 0 0' }}><Move size={13} />Drag to position. Checkered areas save as transparent.</p>
        {allowRarityChange && <label className="field" style={{ marginTop: 12 }} data-testid="field-quick-art-rarity"><span>Animal rarity</span><select className="input" value={selectedRarity} onChange={(event) => setSelectedRarity(event.target.value as Rarity)} data-testid="select-quick-art-rarity">{RARITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><span className="row-sub">Updates the shared catalog rarity and existing copies for all players.</span></label>}
        {allowAbilityChange && <ComplexAbilityPicker
          label="Complex Mode ability"
          value={selectedAbilityId}
          onChange={setSelectedAbilityId}
          disabled={busy}
          testId="select-quick-art-complex-ability"
        />}
        <div className="qa-zoom">
          <button type="button" className="icon-btn" disabled={!img || busy || crop.zoom <= lo + 1e-6} onClick={() => zoomBy(1 / 1.15)} aria-label="Zoom out" data-testid="button-quick-art-zoom-out"><Minus size={16} /></button>
          <input type="range" min={lo} max={MAX_ZOOM} step={0.01} value={crop.zoom} disabled={!img || busy} onChange={(e) => set({ ...crop, zoom: Number(e.target.value) })} aria-label="Zoom" aria-valuetext={`${pct}%`} data-testid="input-quick-art-zoom" />
          <button type="button" className="icon-btn" disabled={!img || busy || crop.zoom >= MAX_ZOOM} onClick={() => zoomBy(1.15)} aria-label="Zoom in" data-testid="button-quick-art-zoom-in"><Plus size={16} /></button>
          <span className="qa-meta" style={{ minWidth: 42, textAlign: 'right' }} data-testid="text-quick-art-zoom">{pct}%</span>
        </div>
        <div className="qa-actions">
          <button type="button" className="btn secondary" disabled={!img || busy} onClick={() => setCrop(fitCrop(w, h))} data-testid="button-quick-art-fit"><Minimize size={15} />Fit whole image</button>
          <button type="button" className="btn secondary" disabled={!img || busy} onClick={() => setCrop(fillCrop())} data-testid="button-quick-art-reset"><Maximize size={15} />Fill frame</button>
          <button type="button" className="btn ghost" disabled={!img || busy} onClick={() => setCrop(fillCrop())} aria-label="Reset crop" data-testid="button-quick-art-reset-crop"><RotateCcw size={15} />Reset</button>
        </div>
      </>}
      <p className="row-sub" style={{ marginTop: 12 }}>{footerNote ?? `Saved as a 1024 px square ${outputFormat === 'image/webp' ? 'optimized WebP' : 'PNG'} and applied to all players right away. Personal art, names, stats and earlier images are kept.`}</p>
      {error && <div className="notice error" role="alert" data-testid="error-quick-art">{error}</div>}
      <div className="qa-foot">
        <button type="button" className="btn ghost" disabled={busy} onClick={tryClose} data-testid="button-quick-art-cancel">Cancel</button>
        {onSkip && <button type="button" className="btn secondary" disabled={busy} onClick={() => {
          if (busyRef.current) return;
          try { setError(''); onSkip(); } catch (cause) { setError(errText(cause)); }
        }} data-testid="button-quick-art-skip">Skip without saving</button>}
        <button type="button" className="btn" disabled={!img || busy || !!decodeError} onClick={() => void save()} data-testid="button-quick-art-save">{busy ? (onSave ? 'Preparing...' : 'Saving...') : saveLabel ?? 'Save shared art'}</button>
      </div>
    </div>
  </div>, document.body);
}
