/** Short letters that stand for a subject: M for Mathematics, Mu for Music. No two are the same. */
const KNOWN: Record<string, string> = {
  'accounting': 'Ac', 'arabic': 'Ar', 'art & design': 'A', 'bengali': 'Be', 'biochemistry': 'Bi', 'biology': 'B',
  'biomedical engineering': 'Bm', 'business studies': 'Bu', 'chemistry': 'C', 'classical civilisation': 'Cl',
  'computer science': 'Co', 'design & technology': 'D', 'drama & theatre': 'Dr', 'economics': 'Ec', 'electronics': 'El',
  'engineering': 'En', 'english': 'E', 'environmental science': 'Ev', 'film studies': 'Fi', 'food technology': 'Fo',
  'french': 'F', 'further mathematics': 'Fu', 'geography': 'G', 'german': 'Ge', 'government & politics': 'Go',
  'greek': 'Gr', 'health & social care': 'He', 'history': 'H', 'information technology': 'In', 'italian': 'I',
  'japanese': 'J', 'korean': 'K', 'latin': 'La', 'law': 'L', 'mandarin chinese': 'Ma', 'marine science': 'Mr',
  'mathematics': 'M', 'media studies': 'Me', 'music': 'Mu', 'music technology': 'Mt', 'philosophy': 'Ph',
  'photography': 'Pt', 'physical education': 'Pe', 'physics': 'P', 'polish': 'Po', 'portuguese': 'Pr',
  'psychology': 'Ps', 'religious studies': 'R', 'sociology': 'So', 'spanish': 'Sp', 'statistics': 'S', 'turkish': 'T',
  'urdu': 'U',
};

export function subjectLetters(names: string[]): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  const take = (name: string, letters: string) => { result.set(name, letters); used.add(letters); };
  for (const name of names) {
    const letters = KNOWN[name.trim().toLowerCase()];
    if (letters && !result.has(name) && !used.has(letters)) take(name, letters);
  }
  for (const name of names) {
    if (result.has(name)) continue;
    const [first = '?', ...rest] = [...name.replace(/[^\p{L}\p{N}]/gu, '')];
    const start = first.toLocaleUpperCase();
    const free = [start, ...rest.map(letter => start + letter.toLocaleLowerCase())].find(option => !used.has(option));
    let letters = free ?? start;
    for (let n = 2; used.has(letters); n += 1) letters = start + n;
    take(name, letters);
  }
  return result;
}
