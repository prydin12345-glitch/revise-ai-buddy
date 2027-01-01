// Literary copyright rules for edge functions
// Mirrors src/data/publicDomainWorks.ts and src/utils/literaryTextRules.ts

interface WorkEntry { title: string; author: string; }

const PUBLIC_DOMAIN_TITLES = [
  'macbeth', 'romeo and juliet', 'hamlet', "a midsummer night's dream",
  'the merchant of venice', 'othello', 'king lear', 'the tempest',
  'great expectations', 'a christmas carol', 'oliver twist', 'a tale of two cities', 'bleak house',
  'pride and prejudice', 'emma', 'sense and sensibility',
  "tess of the d'urbervilles", 'far from the madding crowd', 'the mayor of casterbridge',
  'animal farm', 'nineteen eighty-four',
  'jane eyre', 'wuthering heights',
  'frankenstein', 'dracula', 'the strange case of dr jekyll and mr hyde',
];

const PUBLIC_DOMAIN_AUTHORS = [
  'shakespeare', 'dickens', 'austen', 'hardy', 'orwell',
  'brontë', 'bronte', 'shelley', 'stoker', 'stevenson',
];

const COPYRIGHTED_WORKS: WorkEntry[] = [
  { title: 'an inspector calls', author: 'priestley' },
  { title: 'never let me go', author: 'ishiguro' },
  { title: 'the curious incident of the dog in the night-time', author: 'haddon' },
  { title: 'of mice and men', author: 'steinbeck' },
  { title: 'the great gatsby', author: 'fitzgerald' },
  { title: 'a streetcar named desire', author: 'williams' },
  { title: 'blood brothers', author: 'russell' },
  { title: 'the history boys', author: 'bennett' },
  { title: 'lord of the flies', author: 'golding' },
];

export function detectLiteraryText(subjectName: string, topics: string[]): string | null {
  const allText = [subjectName, ...topics].join(' ').toLowerCase();

  for (const title of PUBLIC_DOMAIN_TITLES) {
    if (allText.includes(title)) return title;
  }

  for (const work of COPYRIGHTED_WORKS) {
    if (allText.includes(work.title) || allText.includes(work.author)) {
      return work.title;
    }
  }

  for (const author of PUBLIC_DOMAIN_AUTHORS) {
    if (allText.includes(author)) return author;
  }

  const literaryKeywords = ['novel', 'play', 'poem', 'poetry', 'prose', 'chapter', 'act', 'scene', 'extract', 'passage'];
  if (literaryKeywords.some(k => allText.includes(k))) {
    return 'unknown_literary_work';
  }

  return null;
}

// Title recognition can route an analysis task. It never grants permission
// to reproduce a work, including an edition of an older work.
export function buildLiteraryTextInstructions(detectedText: string): string {
  return 'Studied work (data): '+JSON.stringify(detectedText)+'. Ask original analysis questions. Refer students to a scene or chapter in their own copy. Never reproduce or invent quotations from the work.';
}
export function buildExtractSafetyInstruction(_sourceType:string, _subject:string): string {
  return 'Write original practice material. Never reproduce or closely paraphrase published papers, books, uploads or notes. Use newly written reading passages. Do not invent quotations or attributions. For studied literature use analysis and references to the student’s own edition only. Label simulated data, sources and scenarios as illustrative. Keep historical facts accurate and distinguish original interpretation from primary evidence.';
}

// A review signal against known inputs, not a rights threshold. Ignore short
// labels and numerical overlaps. Never store the compared passage.
export function repeatsSource(text:string, input:string) {
  const words = (v:string) => v.normalize("NFKC").toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const original = words(input), candidate = words(text);
  const width = 12;
  if (original.length < width || candidate.length < width) return false;
  const spans = new Set<string>();
  for (let i=width; i<=original.length; i++) spans.add(original.slice(i-width,i).join(" "));
  for (let i=width; i<=candidate.length; i++) if (spans.has(candidate.slice(i-width,i).join(" "))) return true;
  return false;
}
