export type ModerationKind =
  | "username"
  | "pet_nickname"
  | "fusion_name"
  | "trophy_evolution_name"
  | "trophy_evolution_prompt"
  | "custom_card_name"
  | "custom_card_description"
  | "prayer_request";

export type ModerationItem = { kind: ModerationKind; text: string };

const CONFUSABLES: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", у: "y", і: "i", ӏ: "l",
  ѕ: "s", ԁ: "d", м: "m", т: "t", в: "b", к: "k", н: "h", ј: "j",
  α: "a", ε: "e", ο: "o", ρ: "p", χ: "x", υ: "y", ι: "i", κ: "k", τ: "t",
};

const KNOWN_PROFANITY = new Set([
  "fuck", "fucker", "fucking", "fucked", "motherfucker", "shit", "shitty",
  "bullshit", "bitch", "bitches", "bitching", "ass", "asshole", "arsehole",
  "bastard", "dick", "dickhead", "cunt", "cock", "prick", "whore",
  "slut", "wanker", "twat", "dammit", "mierda", "joder", "puta", "puto",
  "coño", "cabron", "cabrona", "gilipollas", "putain", "merde", "connard",
  "connasse", "salope", "scheisse", "fick", "arschloch", "hurensohn", "porra",
  "caralho", "stronzo", "puttana", "klootzak", "kurwa", "chuj", "jebac",
  "pierdol", "suka", "blyad", "blyat", "сука", "блядь", "хуй", "пизда",
  "ебать", "orospu", "sik", "bok", "chutiya", "madarchod", "behenchod",
  "くそ", "ちくしょう", "씨발", "개새끼", "좆", "傻逼", "操",
]);

export function normalizeForProfanityCheck(value: string): string {
  return Array.from(value.normalize("NFKD").replace(/n\u0303/gu, "ñ"))
    .filter((char) => !/\p{M}/u.test(char) && !/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/u.test(char))
    .map((char) => CONFUSABLES[char.toLowerCase()] ?? char.toLowerCase())
    .join("")
    .replace(/(?<=[\p{L}\p{N}])[!|](?=[\p{L}\p{N}])/gu, "i")
    .replace(/[013457@$!|]/g, (char) => ({
      "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
      "@": "a", "$": "s", "!": " ", "|": " ",
    })[char] ?? char)
    .replace(/(.)\1+/gu, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function hasKnownProfanity(value: string): boolean {
  const normalized = normalizeForProfanityCheck(value);
  return normalized.split(/\s+/u).some((token) => KNOWN_PROFANITY.has(token));
}

export async function evaluateModerationBatch(
  items: ModerationItem[],
  classify: (items: ModerationItem[]) => Promise<boolean[]>,
): Promise<boolean[]> {
  const results = items.map((item) => !hasKnownProfanity(item.text));
  const pendingIndexes = items.flatMap((item, index) => hasKnownProfanity(item.text) ? [] : [index]);
  if (!pendingIndexes.length) return results;

  const modelResults = await classify(pendingIndexes.map((index) => items[index]));
  if (modelResults.length !== pendingIndexes.length || modelResults.some((value) => typeof value !== "boolean")) {
    throw new Error("Moderation returned an invalid result.");
  }
  pendingIndexes.forEach((index, resultIndex) => {
    results[index] = modelResults[resultIndex];
  });
  return results;
}
