import { expect, it } from 'vitest';
import { getDocumentProxy } from 'unpdf';
import { generateExamPDF } from '@/lib/exam-pdf-generator';
import { responseFixture } from '../../supabase/tests/response-foundation-fixtures';

const base = { id: 'q4', question_number: '4(a)', question_type: 'written', marks: 3 };
const fenced = (source: string, language = '') => ['```' + language, source, '```'].join('\n');

// Inspect actual printed glyph positions. A single flat PDF string would not
// prove that meaningful indentation or blank lines survived the export.
async function glyphs(pdf: Awaited<ReturnType<typeof generateExamPDF>>) {
  const document = await getDocumentProxy(new Uint8Array(pdf.output('arraybuffer')));
  try {
    const items: { text: string; x: number; y: number; right: number; page: number }[] = [];
    for (let page = 2; page <= document.numPages; page++) {
      const content = await (await document.getPage(page)).getTextContent();
      for (const item of content.items) {
        if ('str' in item && item.str.trim()) {
          items.push({ text: item.str, x: item.transform[4], y: item.transform[5], right: item.transform[4] + item.width, page });
        }
      }
    }
    return items;
  } finally { await document.loadingTask.destroy(); }
}

it('prints literal Python line breaks, blank lines, indentation and adjacent formulae', async () => {
  const program = ['def somme_carre(n):', '\ttotal = 0', '', '    for i in range(n):', '        total += i**2', '    return total'].join('\r\n');
  const pdf = await generateExamPDF({ title: 'Mathématiques', questions: [{
    ...base, question_text: ['Soit $x^2$.', fenced(program, 'python'), 'Déterminer la valeur obtenue.'].join('\n'),
  }] }, { includeWorkingSpace: false });
  const items = await glyphs(pdf);
  const position = (line: string) => items.find(i => i.text === line)!;
  const start = position('def somme_carre(n):');
  const assignment = position('total = 0');
  const loop = position('for i in range(n):');
  const body = position('total += i**2');
  const end = position('return total');
  expect(start.y).toBeGreaterThan(assignment.y);
  expect(assignment.y - loop.y).toBeCloseTo(2 * (start.y - assignment.y));
  expect(assignment.x).toBeCloseTo(loop.x);
  expect(assignment.x).toBeGreaterThan(start.x);
  expect(body.x - loop.x).toBeCloseTo(loop.x - start.x);
  expect(end.x).toBeCloseTo(loop.x);
  expect(end.y).toBeLessThan(body.y);
  expect(position('2').y).toBeGreaterThan(position('Soit x').y);
  expect(position('Déterminer la valeur obtenue.').y).toBeLessThan(end.y);
  expect(pdf.output()).not.toContain('```');
});

it('preserves syntax that resembles a table, blank, choice label, mark or LaTeX command', async () => {
  const code = [
    'function choose(idx) {',
    '  const a = primary || fallback;',
    '  const b = a || data[A1];',
    '  return { _____id: b ^ idx, note: "A) | B) | C) $x$" };',
    '}',
  ];
  const pdf = await generateExamPDF({ title: 'Source', questions: [{
    ...base, question_text: ['Complete [BLANK].', fenced(code.join('\n'), 'javascript')].join('\n'),
    correct_answer: fenced('const answer_key = { score: 2 };', 'js'),
  }] }, { includeWorkingSpace: false, includeAnswerKey: true });
  const items = await glyphs(pdf);
  expect(items.map(i => i.text)).toEqual(expect.arrayContaining(code.map(line => line.trim())));
  const key = items.find(i => i.text === 'const answer_key = { score: 2 };')!;
  expect(key.page).toBeGreaterThan(items.find(i => i.text === code[0])!.page);
});

it('wraps long lines without losing characters and paginates unfenced source above the footer', async () => {
  const payload = 'X'.repeat(232);
  const rows = Array.from({ length: 60 }, (_, i) => '    step_' + i + '();');
  const program = ['function run() {', '    //', '    ' + payload, ...rows, '}'].join('\n');
  const pdf = await generateExamPDF({ title: 'Source', questions: [{
    ...base, question_text: program + '\nExplain this program.',
  }] }, { includeWorkingSpace: false });
  const items = await glyphs(pdf);
  const steps = items.filter(i => i.text.startsWith('step_'));
  expect(steps.map(i => i.text)).toEqual(rows.map(row => row.trim()));
  expect(steps.every(i => i.y > 60 && i.y < 765)).toBe(true);
  expect(steps[0].page).toBeLessThan(steps[59].page);
  expect(steps[0].x).toBeCloseTo(steps[59].x);
  const wrapped = items.filter(item => /^X+$/.test(item.text));
  expect(wrapped.map(i => i.text).join('')).toBe(payload);
  expect(wrapped.length).toBeGreaterThan(1);
  expect(wrapped.every(i => i.right < 539)).toBe(true); // A4 with a 20 mm right margin.
});

it('keeps fenced choices, text inserts and table cells literal in structured responses', async () => {
  const { definition } = responseFixture('choice');
  if (definition.kind !== 'choice') throw Error('Expected choice response');
  definition.resourceIds.push('cells');
  definition.options[0].label = fenced('SELECT * FROM score_data;\n', 'sql');
  const pdf = await generateExamPDF({ title: 'Database', questions: [{
    ...base, question_text: 'Tick two queries.', response_definition: definition,
    response_resources: [
      { id: 'experiment', kind: 'text', title: 'Database', text: fenced('CREATE TABLE score_data (\n  row_id INT\n);', 'sql') },
      { id: 'cells', kind: 'table', title: 'Values', columns: ['Name', 'Value'], rows: [['Label', fenced('get_id()', 'js')]] },
    ],
  }] }, { includeWorkingSpace: false });
  const items = await glyphs(pdf);
  expect(items.map(i => i.text)).toEqual(expect.arrayContaining(['SELECT * FROM score_data;', 'CREATE TABLE score_data (', 'row_id INT', 'get_id()']));
  expect(items.every(i => !i.text.includes('```'))).toBe(true);
});

it('places code on separate lines in a cloze prompt and in an authorised structured answer key', async () => {
  const { definition, key } = responseFixture('cloze');
  if (definition.kind !== 'cloze' || key.units[0].rule.kind !== 'text') throw Error('Expected cloze');
  definition.resourceIds = [];
  definition.segments[0] = {text: fenced('for (i = 0; i < 3; i++) {\n    show_id(i);\n}', 'js') + '\nThe next line is '};
  key.units[0].rule.accepted = [fenced('log_total(i);', 'js')];
  const pdf = await generateExamPDF({ title: 'Code', questions: [{
    ...base, marks: 2, question_text: 'Complete this program.', response_definition: definition, response_key: key,
  }] }, { includeWorkingSpace: false, includeAnswerKey: true });
  const items = await glyphs(pdf);
  const loop = items.find(i => i.text.startsWith('for (i = 0;'));
  const call = items.find(i => i.text === 'show_id(i);');
  expect(call!.x).toBeGreaterThan(loop!.x);
  expect(call!.y).toBeLessThan(loop!.y);
  expect(items.find(i => i.text === 'log_total(i);')!.page).toBeGreaterThan(loop!.page);
  expect(items.every(i => !i.text.includes('```'))).toBe(true);
});

it('keeps original indentation on every line of a legacy code option', async () => {
  const pdf = await generateExamPDF({ title: 'Scripts', questions: [{
    ...base, question_type: 'mcq', question_text: 'Choose the valid function.',
    options: ['  function legacy() {\n    return account_id;\n  }', 'No', 'Neither', 'Both'].map((text,i) => ({ label: 'ABCD'[i], text })),
  }] }, { includeWorkingSpace: false });
  const items = await glyphs(pdf);
  const first = items.find(i => i.text === 'function legacy() {')!;
  const third = items.find(i => i.text === '}')!;
  expect(first.x).toBeCloseTo(third.x);
  expect(items.find(i => i.text === 'return account_id;')!.x).toBeGreaterThan(first.x);
});
