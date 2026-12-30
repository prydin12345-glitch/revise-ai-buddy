/** The 3D pictures a subject can use. They are grey, and SubjectTint colours them to match the subject. */
const files = import.meta.glob<string>('../assets/subject-art/*.webp', { eager: true, query: '?url', import: 'default' });
const file = (name: string) => files[`../assets/subject-art/${name}.webp`];

export const NO_ART = 'none';
interface ArtEntry { id: string; name: string; words: string }

/** `words` are matched against the start of any word in the subject name. The first match wins. */
const LIBRARY: ArtEntry[] = [
  { id: 'health', name: 'Health', words: 'nurs|medic|health|anatom|pharm|dent|care|physio|midwi|vet|clinic|paramed' },
  { id: 'dna', name: 'Life science', words: 'bio|gene|life|zoo|botan' },
  { id: 'molecule', name: 'Chemistry', words: 'chem|material|food' },
  { id: 'planet', name: 'Physics and space', words: 'physic|astro|space' },
  { id: 'sponge', name: 'Mathematics', words: 'math|stat|geomet|algebra|calcul' },
  { id: 'chip', name: 'Computing', words: 'comput|software|program|cod|cyber|data|electr|ai\\b' },
  { id: 'gears', name: 'Engineering', words: 'engine|mechan|motor|manufact|robot' },
  { id: 'valve', name: 'Trades', words: 'plumb|gas|heat|weld|trade|pipe' },
  { id: 'buildings', name: 'Building', words: 'archit|build|construct|survey|urban|property|civil|brick|carpent' },
  { id: 'network', name: 'People and mind', words: 'psych|socio|social|neuro|counsel|child' },
  { id: 'columns', name: 'Law and history', words: 'law|legal|histor|classic|politic|philos|relig|theolog|govern|crimin' },
  { id: 'books', name: 'Reading and writing', words: 'engl|litera|educat|teach|writ|journal|read' },
  { id: 'bubbles', name: 'Languages', words: 'lang|french|spanish|german|italian|arabic|chinese|commun|linguis|media' },
  { id: 'globe', name: 'Places and travel', words: 'geog|travel|touris|environ|climat|internat|hospital' },
  { id: 'bars', name: 'Business', words: 'busin|econ|account|financ|market|manag' },
  { id: 'ribbon', name: 'Art and design', words: 'art|design|fashion|photo|drama|dance|film|textil' },
  { id: 'keys', name: 'Music', words: 'music|piano|sound|audio' },
  { id: 'paper', name: 'Any subject', words: '' },
];

export interface SubjectArt { id: string; name: string; /** Large picture for the banner. */ large: string; /** Small picture for tiles. */ small: string }
export const SUBJECT_ART: SubjectArt[] = LIBRARY.map(({ id, name }) => ({ id, name, large: file(`${id}_g`), small: file(`${id}_s`) }));

const patterns = LIBRARY.filter(entry => entry.words).map(entry => [entry.id, new RegExp(`\\b(${entry.words})`, 'i')] as const);
export const matchedArtId = (subjectName: string) => patterns.find(([, pattern]) => pattern.test(subjectName))?.[0] ?? 'paper';

/** A picture the student chose wins. Older saved symbols are not picture ids, so those subjects are matched by name. */
export function subjectArt(subjectName: string, saved?: string | null): SubjectArt | null {
  if (saved === NO_ART) return null;
  const find = (id?: string | null) => SUBJECT_ART.find(art => art.id === id);
  return find(saved) ?? find(matchedArtId(subjectName)) ?? null;
}
