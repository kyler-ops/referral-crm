// Name normalization + similarity for matching tracker names to OvertureXL clients.

export function normalizeKey(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9/&\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Key used to identify a person name: lowercase, letters only, single spaces. */
export function personKey(first: string | null | undefined, last?: string | null): string {
  return normalizeKey([first, last].filter(Boolean).join(" ")).replace(/[/&]/g, " ").replace(/\s+/g, " ").trim();
}

const NICKNAMES: string[][] = [
  ["william", "bill", "billy", "will", "willie"],
  ["robert", "rob", "bob", "bobby", "robbie"],
  ["thomas", "tom", "tommy"],
  ["richard", "rich", "rick", "dick"],
  ["james", "jim", "jimmy", "jamie"],
  ["joseph", "joe", "joey"],
  ["john", "jack", "johnny"],
  ["ronald", "ron", "ronnie"],
  ["anthony", "tony", "anton"],
  ["cynthia", "cindy"],
  ["margaret", "peggy", "maggie", "meg", "marge"],
  ["lucille", "lucile", "lucy"],
  ["edward", "ed", "eddie", "ted"],
  ["kenneth", "ken", "kenny"],
  ["lawrence", "larry"],
  ["daniel", "dan", "danny"],
  ["david", "dave"],
  ["stephen", "steve", "steven"],
  ["patricia", "pat", "patty", "tricia"],
  ["elizabeth", "liz", "beth", "betty", "bettye"],
  ["dorothy", "dot", "dottie"],
  ["katherine", "kathy", "kate", "kathleen", "catherine"],
  ["tatiana", "tania", "tanya"],
  ["frederick", "fred", "fredric"],
  ["albert", "al"],
  ["gerald", "jerry"],
  ["phillip", "phil", "philip"],
  ["stephanie", "steph"],
  ["deborah", "debbie", "deb"],
  ["susan", "sue"],
];
const NICK_INDEX = new Map<string, number>();
NICKNAMES.forEach((group, i) => group.forEach((n) => NICK_INDEX.set(n, i)));

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aM = new Array<boolean>(a.length).fill(false);
  const bM = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (bM[j] || a[i] !== b[j]) continue;
      aM[i] = bM[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aM[i]) continue;
    while (!bM[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Same person's first name? Exact, nickname group, or a near-spelling (Marian/Marion). */
export function firstNamesCompatible(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const ga = NICK_INDEX.get(a);
  if (ga !== undefined && ga === NICK_INDEX.get(b)) return true;
  if (a.replace(/\s/g, "") === b.replace(/\s/g, "")) return true;
  return jaroWinkler(a, b) >= 0.92;
}

const RELATION_WORDS = new Set([
  "mom", "mother", "dad", "father", "husband", "wife", "son", "daughter", "brother", "sister", "aunt", "uncle",
  "parent", "parents", "grandmother", "grandfather", "kin", "self", "unknown", "client", "his", "her", "of", "s",
  "mr", "mrs", "ms", "dr", "sr", "jr", "in", "law", "the",
]);

export interface NameCandidate {
  first: string | null; // may be multi-token ("mary ann")
  last: string | null;
  key: string;
  /** "full" = first+last, "last" = surname only, "first" = given name only */
  kind: "full" | "last" | "first";
  via: string; // where the candidate came from
}

function tokens(s: string): string[] {
  return normalizeKey(s)
    .replace(/[/&]/g, " ")
    .split(" ")
    .filter((t) => t && !RELATION_WORDS.has(t));
}

function personFrom(part: string, fallbackLast: string | null, via: string): NameCandidate | null {
  const t = tokens(part);
  if (!t.length) return null;
  if (t.length === 1) {
    if (fallbackLast) return { first: t[0], last: fallbackLast, key: `${t[0]} ${fallbackLast}`, kind: "full", via };
    return { first: null, last: null, key: t[0], kind: "first", via };
  }
  const last = t[t.length - 1];
  const first = t.slice(0, -1).join(" ");
  return { first, last, key: `${first} ${last}`, kind: "full", via };
}

/**
 * Turn a tracker name into person candidates.
 *  "Ann/Bob Smith"                  -> ann smith, bob smith
 *  "Al Jones and Bea Cole"         -> al jones, bea cole
 *  "Smithfield"                      -> surname-only (capitalized single word)
 *  "dad of Amy Smith"/"husband"    -> surname hint from the name or contact column
 */
export function nameCandidates(rawName: string, contact?: string | null): NameCandidate[] {
  const raw = (rawName ?? "").trim();
  const out: NameCandidate[] = [];
  const base = raw.replace(/\([^)]*\)/g, " ").trim();
  const relational = /\b(mom|mother|dad|father|husband|wife|kin|parent)\b/i.test(base);

  if (relational) {
    // "dad of Amy Smith" -> surname Smith; "husband" + contact "Jane Doe" -> Doe
    const ofMatch = base.match(/\bof\s+(.+)$/i);
    const src = ofMatch ? ofMatch[1] : null;
    const t = src ? tokens(src) : [];
    if (t.length >= 2) out.push({ first: null, last: t[t.length - 1], key: t[t.length - 1], kind: "last", via: "relation" });
    const named = tokens(base.replace(/\bof\s+.+$/i, ""));
    if (!t.length && named.length >= 2) {
      const p = personFrom(named.join(" "), null, "name");
      if (p) out.push(p);
    }
    const cleanContact = (contact ?? "").replace(/\S+@\S+/g, " ").replace(/[\d()+-]{7,}/g, " ");
    if (!out.length && cleanContact.trim()) {
      const ct = tokens(cleanContact.replace(/[;,].*$/, ""));
      if (ct.length >= 2) out.push({ first: null, last: ct[ct.length - 1], key: ct[ct.length - 1], kind: "last", via: "contact" });
    }
    return out;
  }

  // Couples: split on " and ", "/", "&"; distribute a shared surname.
  const parts = base.split(/\s+and\s+|\s*\/\s*|\s*&\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    const lastPart = tokens(parts[parts.length - 1]);
    const sharedLast = lastPart.length >= 2 ? lastPart[lastPart.length - 1] : null;
    parts.forEach((p) => {
      const c = personFrom(p, tokens(p).length === 1 ? sharedLast : null, "couple");
      if (c) out.push(c);
    });
    return out;
  }

  const t = tokens(base);
  if (t.length === 1) {
    // A lone word ("Smithfield", "Fern", "Odell"): try it as both a surname and a given name.
    out.push({ first: null, last: t[0], key: t[0], kind: "last", via: "single" });
    out.push({ first: t[0], last: null, key: t[0], kind: "first", via: "single" });
    return out;
  }
  const p = personFrom(base, null, "name");
  if (p) out.push(p);
  return out;
}

export interface ClientName {
  id: number;
  first: string;
  last: string;
}

/** 0..1 similarity between a candidate and a client, plus whether first names agree. */
export function scoreCandidate(c: NameCandidate, client: ClientName): { score: number; firstOk: boolean } {
  const cf = personKey(client.first);
  const cl = personKey(client.last);
  if (c.kind === "full" && c.first && c.last) {
    const ls = jaroWinkler(c.last, cl);
    const firstOk = firstNamesCompatible(c.first, cf);
    // Surnames must be close (typo-level: one or two letters off, e.g. Grey/Gray);
    // Jaro-Winkler is generous on short unrelated strings, so anything less is noise.
    if (ls < 0.85) return { score: 0, firstOk };
    const fs = firstOk ? 1 : jaroWinkler(c.first, cf) >= 0.8 ? 0.4 : 0;
    return { score: 0.6 * ls + 0.4 * fs, firstOk };
  }
  if (c.kind === "last" && c.last) {
    // Surname only: never better than "probable".
    const ls = jaroWinkler(c.last, cl);
    return { score: ls >= 0.95 ? 0.8 * ls : 0, firstOk: false };
  }
  if (c.kind === "first" && c.first) {
    return { score: 0.45 * (firstNamesCompatible(c.first, cf) ? 1 : 0), firstOk: firstNamesCompatible(c.first, cf) };
  }
  return { score: 0, firstOk: false };
}
