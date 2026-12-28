// Referral source normalization: messy free text -> Organization + Contact.
// This dictionary is the *seed*; every resolved raw string is stored in
// source_aliases, where the user can correct it and the correction sticks.

export const CATEGORIES = [
  "Placement agency",
  "Internal / co-owner",
  "Rehab / SNF",
  "Hospital",
  "Senior living",
  "Hospice",
  "Physician",
  "Care manager / professional",
  "Direct / digital",
  "Client referral",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

interface ContactDef {
  name: string;
  re: RegExp;
  /** true when the contact's name alone identifies the org (e.g. a placement advisor everyone knows by name) */
  impliesOrg?: boolean;
}
export interface OrgDef {
  name: string;
  category: Category;
  re: RegExp | null;
  contacts: ContactDef[];
  /** When this org appears in a compound source ("A / B"), it is always credited as primary. */
  alwaysPrimary?: boolean;
  /** Flag for review when the text matches this but no single contact can be picked (e.g. two staff share a first name). */
  ambiguousContact?: { re: RegExp; reason: string };
}

// ---------------------------------------------------------------------------
// EXAMPLE RULES. Every name below is made up. Replace this list with your own
// referral partners: one entry per organization, a regex that matches how your
// team writes it in the tracker, and the contacts you hear from most.
// Anything that doesn't match lands in the Data Quality queue, where you map it
// once in the UI and the mapping sticks (stored in source_aliases).
// ---------------------------------------------------------------------------
export const ORG_DEFS: OrgDef[] = [
  {
    name: "Bright Path Placement",
    category: "Placement agency",
    re: /bright\s*path/i,
    contacts: [
      { name: "Pat Rivera", re: /pat rivera/i, impliesOrg: true },
      { name: "Morgan Hale", re: /morgan hale/i, impliesOrg: true },
      { name: "Chris Dale", re: /chris dale/i },
    ],
  },
  {
    name: "Harbor Senior Advisors",
    category: "Placement agency",
    re: /harbor/i,
    contacts: [{ name: "Jamie Lee", re: /jamie lee/i, impliesOrg: true }],
  },
  {
    // Example of a person who is their own source (e.g. a business partner in another territory).
    name: "Sam Ortiz",
    category: "Internal / co-owner",
    re: /sam\s*ortiz/i,
    contacts: [],
    alwaysPrimary: true,
  },
  {
    name: "Lakeside Rehab",
    category: "Rehab / SNF",
    re: /lakeside/i,
    contacts: [
      { name: "Dana Brooks", re: /dana\s+b(?:rooks)?\b/i, impliesOrg: true },
      { name: "Dana Fields", re: /dana\s+f(?:ields)?\b/i, impliesOrg: true },
    ],
    ambiguousContact: { re: /\bdana\b/i, reason: "two Danas at Lakeside Rehab: which one?" },
  },
  { name: "General Hospital", category: "Hospital", re: /general hospital/i, contacts: [] },
  { name: "Maple Grove Senior Living", category: "Senior living", re: /maple grove/i, contacts: [{ name: "Robin", re: /robin/i }] },
  { name: "Riverbend Hospice", category: "Hospice", re: /riverbend/i, contacts: [] },
  { name: "Northside Family Medicine", category: "Physician", re: /northside/i, contacts: [] },
  { name: "Elder Law Group", category: "Care manager / professional", re: /elder law/i, contacts: [] },
  { name: "Organic", category: "Direct / digital", re: /organic|website|nextdoor|neighborhood|networking|chat\s*gpt/i, contacts: [] },
  {
    name: "Client / personal referral",
    category: "Client referral",
    re: /\(client\)|previous client/i,
    contacts: [],
  },
];

export function subChannel(part: string): string | null {
  const s = part.toLowerCase();
  if (/chat\s*gpt|ai search/.test(s)) return "AI search";
  if (/website/.test(s)) return "Website";
  if (/nextdoor/.test(s)) return "NextDoor";
  if (/networking/.test(s)) return "Networking";
  if (/neighborhood|from \w+/.test(s)) return "Word of mouth";
  return null;
}

export interface SourceResolution {
  org: string | null;
  contact: string | null;
  subChannel: string | null;
  secondaryOrg: string | null;
  secondaryContact: string | null;
  needsReview: boolean;
  reviewReason: string | null;
}

interface PartHit {
  org: string | null;
  contact: string | null;
  sub: string | null;
}

function resolvePart(part: string): PartHit {
  const p = part.trim();
  let org: OrgDef | undefined = ORG_DEFS.find((o) => o.re && o.re.test(p));
  let contact: string | null = null;
  // A contact whose name alone identifies the org.
  for (const o of ORG_DEFS) {
    for (const c of o.contacts) {
      if (c.impliesOrg && c.re.test(p) && (!org || org === o)) {
        org = o;
        contact = c.name;
      }
    }
  }
  if (org && !contact) contact = org.contacts.find((c) => c.re.test(p))?.name ?? null;
  return { org: org?.name ?? null, contact, sub: org?.name === "Organic" ? subChannel(p) : null };
}

/**
 * "Bright Path - Pat Rivera"                -> Bright Path Placement / Pat Rivera
 * "Sam Ortiz/Jamie Lee"                     -> Sam Ortiz (primary) + Harbor/Jamie Lee (secondary), flagged
 * "Bright Path - Ashley/Chris Dale"         -> one org, merged
 * "Bright Path/Sam Ortiz"                   -> Sam Ortiz primary (alwaysPrimary), Bright Path secondary
 */
export function resolveSource(raw: string | null | undefined): SourceResolution {
  const s = (raw ?? "").replace(/\s+/g, " ").trim();
  const empty: SourceResolution = { org: null, contact: null, subChannel: null, secondaryOrg: null, secondaryContact: null, needsReview: true, reviewReason: "blank source" };
  if (!s) return empty;

  const parts = s.split(/\s*\/\s*/).filter(Boolean);
  const hits = parts.map(resolvePart);
  const whole = resolvePart(s);

  // Merge parts that point at the same org ("Ashley/Chris Dale", "Jamie Lee/Harbor").
  const distinct: PartHit[] = [];
  for (const h of hits) {
    if (!h.org) continue;
    const same = distinct.find((d) => d.org === h.org);
    if (same) {
      same.contact = same.contact ?? h.contact;
      same.sub = same.sub ?? h.sub;
    } else distinct.push({ ...h });
  }

  if (distinct.length === 0) {
    if (whole.org) return { org: whole.org, contact: whole.contact, subChannel: whole.sub, secondaryOrg: null, secondaryContact: null, needsReview: false, reviewReason: null };
    return { ...empty, reviewReason: "unmapped source" };
  }

  // Orgs flagged alwaysPrimary win the primary slot when present.
  const pinIdx = distinct.findIndex((d) => ORG_DEFS.find((o) => o.name === d.org)?.alwaysPrimary);
  if (pinIdx > 0) distinct.unshift(...distinct.splice(pinIdx, 1));

  const [primary, secondary] = distinct;
  const primaryDef = ORG_DEFS.find((o) => o.name === primary.org)!;
  // "Bright Path - Ashley/Chris Dale": the contact sits in a part with no org name.
  if (!primary.contact) primary.contact = primaryDef.contacts.find((c) => c.re.test(s))?.name ?? null;
  const unresolvedParts = parts.filter((p, i) => !hits[i].org && !primaryDef.contacts.some((c) => c.re.test(p)));
  const compound = distinct.length > 1;
  const ambiguousContact = !primary.contact && primaryDef.ambiguousContact?.re.test(s) ? primaryDef.ambiguousContact.reason : null;
  const wordOfMouth = primary.org === "Organic" ? s.match(/\bfrom\s+([A-Za-z]+)/i) : null;
  const reviewReason = compound
    ? "compound source: first listed is primary"
    : ambiguousContact
      ? ambiguousContact
      : wordOfMouth
        ? `word of mouth from "${wordOfMouth[1]}": possibly a client referral`
        : unresolvedParts.length
          ? `unrecognized part: "${unresolvedParts.join(" / ")}"`
          : null;
  return {
    org: primary.org,
    contact: primary.contact,
    subChannel: primary.sub,
    secondaryOrg: secondary?.org ?? null,
    secondaryContact: secondary?.contact ?? null,
    needsReview: reviewReason !== null,
    reviewReason,
  };
}
