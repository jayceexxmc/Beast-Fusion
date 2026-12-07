const ANIMAL_NAME_FIXES: Record<string, string> = {
  "amrrican kestrel": "American Kestrel",
  "artic hare": "Arctic Hare",
  "hawkbill sea turtle": "Hawksbill Sea Turtle",
};

/** Standardize common-name display while leaving scientific binomials untouched. */
export function displayAnimalName(name: string, scientificName?: string | null): string {
  const trimmed = name.trim();
  if (!trimmed) return name;
  if (scientificName?.trim().toLocaleLowerCase('en-US') === trimmed.toLocaleLowerCase('en-US')) return trimmed;

  const correction = ANIMAL_NAME_FIXES[trimmed.toLocaleLowerCase('en-US')];
  if (correction) return correction;

  return trimmed.toLocaleLowerCase('en-US').replace(/(^|[\s(])(\p{L})/gu, (_match, prefix: string, letter: string) =>
    `${prefix}${letter.toLocaleUpperCase('en-US')}`,
  );
}
