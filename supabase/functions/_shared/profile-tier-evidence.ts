import type { ProfileEvidence } from "./profile-evidence.ts";
import { sourceTextIncludes } from "./source-text-match.ts";

/**
 * A document that describes several tiers of entry is not a document about
 * one of them. The student's selection chooses the tier; the source only has
 * to cover it. This module decides that locally from the literal page text the
 * reader was given, so the outcome never depends on a model repeating it.
 */
export type EntryTier = "foundation" | "higher";
export interface TierSourcePage { documentId: string; page: number; text: string }
export interface TierPassage { documentId: string; page: number; quote: string; tiers: EntryTier[] }
export type TierResolution =
  | { status: "supported"; passage: TierPassage; documentTiers: EntryTier[] }
  | { status: "conflict"; message: string }
  | { status: "absent"; documentTiers: EntryTier[] };

const TIER = "(foundation|higher)(?:\\s+(?:and|or|and\\s+the|or\\s+the)\\s+(foundation|higher))?";
// "Higher tier", "Foundation and Higher tier papers", "Two tiers are available: Foundation and Higher".
const NAMED = new RegExp(`\\b${TIER}[ \\t\\n-]+tiers?\\b|\\btiers?\\b[^.\\n]{0,60}?\\b${TIER}\\b`, "gi");
// A statement that a tier is unavailable does not show the source covers it.
const NEGATED = /\b(?:no|not|never|without|excluding|except|unavailable)\b[^.\n]{0,40}$/i;
const QUOTE_LIMIT = 200;

/** Every literal passage that names a tier of entry, in page order. */
export function tierPassages(pages: TierSourcePage[]): TierPassage[] {
  const found: TierPassage[] = [];
  for (const page of pages) {
    for (const match of page.text.matchAll(NAMED)) {
      const start = match.index!, end = start + match[0].length;
      const lineStart = page.text.lastIndexOf("\n", start - 1) + 1;
      if (NEGATED.test(page.text.slice(lineStart, start))) continue;
      const next = page.text.indexOf("\n", end), lineEnd = next < 0 ? page.text.length : next;
      const line = page.text.slice(lineStart, lineEnd).trim();
      const quote = line.length <= QUOTE_LIMIT ? line : match[0].trim();
      const tiers = [...new Set(match.slice(1).filter(Boolean).map(name => name.toLowerCase() as EntryTier))];
      if (!quote || quote.length > QUOTE_LIMIT || !tiers.length) continue;
      const same = found.find(item => item.documentId === page.documentId && item.page === page.page && item.quote === quote);
      if (same) same.tiers = [...new Set([...same.tiers, ...tiers])];
      else found.push({ documentId: page.documentId, page: page.page, quote, tiers });
    }
  }
  return found;
}

/**
 * Entry codes that differ only in a final F or H are the Foundation and
 * Higher entries of one paper. A lone code proves nothing: the sibling must
 * be printed too, so an unrelated code ending in H is never read as a tier.
 */
export function entryCodeTier(code: string | null | undefined, printedCodes: string[]): EntryTier | null {
  const own = code?.trim().match(/^(.*\d[\s/._-]?)([FH])$/i);
  if (!own) return null;
  const letter = own[2].toUpperCase(), other = letter === "F" ? "H" : "F";
  const key = (value: string) => value.replace(/\s+/g, "").toUpperCase();
  const sibling = key(own[1]) + other;
  if (!printedCodes.some(printed => key(printed) === sibling)) return null;
  return letter === "F" ? "foundation" : "higher";
}

const CODE_TOKEN = /\b[A-Z0-9]{2,8}(?:[/._-][A-Z0-9]{1,4}){0,2}[FH]\b/gi;

export interface TierSelection {
  selected: EntryTier;
  /** The confirmed paper's own code, when it has one. */
  component?: string | null;
  /** Codes printed for this paper or offered as its siblings. */
  printedCodes?: string[];
  /** Where the confirmed paper is described. */
  paperPages?: Array<{ documentId: string; page: number }>;
}

export function resolveSelectedTier(pages: TierSourcePage[], selection: TierSelection): TierResolution {
  const passages = tierPassages(pages);
  const documentTiers = [...new Set(passages.flatMap(passage => passage.tiers))];
  const label = selection.selected === "higher" ? "Higher" : "Foundation";
  const otherLabel = selection.selected === "higher" ? "Foundation" : "Higher";
  const printed = [...(selection.printedCodes ?? []),
    ...pages.flatMap(page => page.text.match(CODE_TOKEN) ?? [])];
  const codeTier = documentTiers.length > 1 ? entryCodeTier(selection.component, printed) : null;
  if (codeTier && codeTier !== selection.selected)
    return { status: "conflict", message:
      `The selected paper code is the ${otherLabel} tier entry, but ${label} tier is selected. Choose the ${label} tier code, or change the tier.` };
  const onPaper = (passage: TierPassage) => Boolean(selection.paperPages?.some(page =>
    page.documentId === passage.documentId && page.page === passage.page));
  const paper = passages.filter(onPaper);
  if (paper.length && !paper.some(passage => passage.tiers.includes(selection.selected)))
    return { status: "conflict", message:
      `The source describes this paper for ${otherLabel} tier only, but ${label} tier is selected. Change the tier, or add the ${label} tier assessment.` };
  const naming = (list: TierPassage[]) => list.find(passage => passage.tiers.includes(selection.selected));
  const passage = naming(paper) ?? naming(passages);
  return passage ? { status: "supported", passage, documentTiers } : { status: "absent", documentTiers };
}

export class SelectedTierConflict extends Error {}

/**
 * Give the selected tier its own literal reference, or leave it unknown.
 * Never invents a quote and never widens what the source says: a paper the
 * source ties to the other tier is a conflict, and silence stays unknown.
 */
export function applySelectedTierEvidence<E extends Pick<ProfileEvidence, "identity" | "facts" | "claims" | "documents">>(
  evidence: E,
  pages: TierSourcePage[],
  selection: TierSelection,
  limits: { locations: number; claims: number } = { locations: 40, claims: 60 },
): TierResolution {
  const usable = pages.filter(page => evidence.documents.some(document =>
    document.id === page.documentId && document.state === "active" && document.role !== "curriculum"));
  const resolution = resolveSelectedTier(usable, selection);
  if (resolution.status === "conflict") throw new SelectedTierConflict(resolution.message);
  const tierClaims = evidence.claims.filter(claim => claim.field === "tier");
  if (resolution.status === "absent") {
    // Repeating the student's own choice without a reference is not evidence.
    if (evidence.facts.tier === selection.selected && !tierClaims.length) evidence.facts.tier = null;
    return resolution;
  }
  const { passage } = resolution;
  const document = evidence.documents.find(source => source.id === passage.documentId)!;
  let location = document.locations.find(item => item.page === passage.page && sourceTextIncludes(item.text, passage.quote));
  if (!location) {
    if (document.locations.length >= limits.locations)
      throw Error("The evidence needs room for its tier reference.");
    let id = "source-tier-reference";
    while (document.locations.some(item => item.id === id)) id += "-tier";
    location = { id, page: passage.page, section: "Tiers of entry", text: passage.quote };
    document.locations.push(location);
  }
  // The source covers several tiers; a model's pick among them decides nothing.
  evidence.claims = evidence.claims.filter(claim => claim.field !== "tier");
  if (evidence.claims.length >= limits.claims)
    throw Error("The evidence needs room for its tier reference.");
  evidence.claims.push({ field: "tier", documentId: document.id, locationId: location.id, quote: passage.quote, rule: "mandatory" });
  evidence.facts.tier = selection.selected;
  evidence.identity.tier = selection.selected;
  return resolution;
}
