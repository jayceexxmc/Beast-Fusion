export function packDisplayName(name: string): string {
  const label = name.trim().replace(/\bcrates\b/gi, 'Packs').replace(/\bcrate\b/gi, 'Pack');
  if (!label) return 'Pack';
  return /\bpacks?\b/i.test(label) ? label : `${label} Pack`;
}
