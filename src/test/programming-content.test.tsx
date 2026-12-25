import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MathRenderer } from '@/components/MathRenderer';
import { ManualQuestionEditor } from '@/components/tutor/ManualQuestionEditor';
import { InsertPanel } from '@/components/insert/InsertPanel';
import { FillInBlankRenderer, countBlanks, hasFillInBlanks } from '@/components/FillInBlankRenderer';
import { hasInteractiveTable, removeTableFromContent } from '@/components/InteractiveExamTable';
import { scrubOptionText, stripInlineMCQOptions } from '@/components/quiz/types';
import ReviewQuestions from '@/pages/ReviewQuestions';
import { ResponseInput } from '@/components/responses/ResponseInput';
import { ResponseReview } from '@/components/responses/ResponseReview';
import { responseFixture, responseQuestion } from '../../supabase/tests/response-foundation-fixtures';

const draft = vi.hoisted(() => ({ id: 'item', question_number: '4(a)', question_text: '', question_type: 'short_answer', marks: 2 }));
vi.mock('@/components/dashboard/DashboardLayout', () => ({ DashboardLayout: ({ children }) => children }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from() {
    return {
      select() { return this; }, eq() { return this; },
      async order() { return { data: [{ ...draft }] }; },
      async maybeSingle() { return { data: {} }; },
      update(value: { question_text: string }) {
        return { async eq() { draft.question_text = value.question_text; return { error: null }; } };
      },
    };
  },
} }));
afterEach(cleanup);

const source = [
  'function preview(x_1) {',
  '\tconst html = "<em>literal</em>";',
  '',
  '    return x_1 ** 2 + x_1 * 3 * 4; // $state$ [M1] _____',
  '}',
].join('\n');
const block = ['```javascript', source, '```'].join('\n');

it('renders code as literal text surrounded by normal paragraphs, equations and a table', () => {
  const content = ['Evaluate $x^2$.', block, 'Explain your reasoning.', '| n | n+1 |', '|---|---|', '| 3 | 4 |'].join('\n');
  const { container } = render(<MathRenderer content={content} hasMath question={{question_text: content}} />);
  const code = container.querySelector('pre code');
  expect(code?.textContent).toBe(source);
  expect(code?.childElementCount).toBe(0);
  expect(code?.parentElement).toHaveClass('whitespace-pre', 'overflow-x-auto');
  expect(container.querySelectorAll('.katex')).toHaveLength(1);
  expect(container.querySelector('annotation')?.textContent).toBe('x^2');
  expect(screen.getByText('Explain your reasoning.')).toBeVisible();
  expect(screen.getAllByRole('table')).toHaveLength(1);
});

it('does not interpret code as editable table cells, duplicate options or blank placeholders', () => {
  const program = ['~~~text', 'A) [ BLANK ]', '| foo | |', '~~~'].join('\n');
  expect(hasInteractiveTable(program)).toBe(false);
  expect(hasFillInBlanks(program)).toBe(false);
  expect(removeTableFromContent(program)).toBe(program);
  expect(stripInlineMCQOptions(program, 'mcq')).toBe(program);
  const content = ['The input is _____.', program, 'The output is [ BLANK ].'].join('\n');
  expect(countBlanks(content)).toBe(2);
  const change = vi.fn();
  const { container } = render(<FillInBlankRenderer questionId="q" content={content} answers={{}} onAnswerChange={change} />);
  expect(container.querySelector('pre code')?.textContent).toBe('A) [ BLANK ]\n| foo | |');
  const inputs = screen.getAllByRole('textbox');
  expect(inputs).toHaveLength(2);
  fireEvent.change(inputs[1], { target: { value: '17' } });
  expect(change).toHaveBeenCalledWith('blank_1', '17');
});

it('keeps leading variable names in multiline options while removing real prefixes', () => {
  const code = 'A.append(42)\nprint(A)';
  expect(scrubOptionText(code)).toBe(code);
  expect(scrubOptionText('A) ' + block)).toBe(block);
  expect(scrubOptionText('B. A string')).toBe('A string');
});

it('keeps multiline answer options and shared extracts readable', () => {
  const { container } = render(<>
    <label><MathRenderer content={block} inline /></label>
    <InsertPanel figures={[{ type: 'text_extract', paragraphs: [block], title: 'Source' }]} />
  </>);
  expect(Array.from(container.querySelectorAll('code'), element => element.textContent)).toEqual([source, source]);
  expect(container.querySelector('label pre')).toBeNull();
});

it('round trips a draft through the question editor with its original fence and indentation', async () => {
  draft.question_text = ['Trace the code.', block].join('\n');
  const { container } = render(<MemoryRouter initialEntries={['/review/draft']}><Routes>
    <Route path="/review/:draftId" element={<ReviewQuestions />} />
  </Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  const editor = screen.getByLabelText('Question Text');
  expect(editor).toHaveValue(draft.question_text);
  const edited = draft.question_text.replace('return', '    return');
  fireEvent.change(editor, { target: { value: edited } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(container.querySelector('pre code')?.textContent).toBe(source.replace('return', '    return')));
  expect(draft.question_text).toBe(edited);
});

it('leaves code alone when the tutor applies a maths shortcut to surrounding prose', () => {
  const python = ['```', 'def f(x):', '    return sqrt(x)', '```'].join('\n');
  const change = vi.fn();
  render(<ManualQuestionEditor questionText={python + '\nEvaluate sqrt(81).'} subjectName="Maths" topicTag=""
    expectedAnswer="" maxMarks={2} onQuestionTextChange={change} onExpectedAnswerChange={vi.fn()}
    onTopicTagChange={vi.fn()} onMaxMarksChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Convert "sqrt\(81\)"/ }));
  expect(change).toHaveBeenCalledWith(python + '\nEvaluate $\\sqrt{81}$.');
});

it.each(['choice', 'grid', 'cloze', 'fields'] as const)('keeps code in %s prompts when input formats are enabled', kind => {
  const { definition } = responseFixture(kind);
  switch (definition.kind) {
    case 'choice': definition.options[0].label = block; break;
    case 'grid': definition.rows[0].label = block; break;
    case 'cloze': definition.segments[0] = { text: block }; break;
    case 'fields': definition.fields[0].label = block; break;
  }
  const { container } = render(<ResponseInput questionId={responseQuestion} definition={definition} value={null} />);
  expect(container.querySelector('code')?.textContent).toBe(source);
});

it('preserves code in shared table cells and only shows the private code solution on release', () => {
  const { definition, key } = responseFixture('text');
  key.units[0].rule = { kind: 'rubric', guidance: block };
  const question = { id: responseQuestion, response_definition: definition, response_key: key, response_resources: [
    { id: 'experiment', kind: 'table' as const, title: 'Programs', columns: ['A'], rows: [[block]] },
  ] };
  const { container, rerender } = render(<ResponseReview question={question} solutionsReleased={false} />);
  expect(container.querySelector('td code')?.textContent).toBe(source);
  expect(container.querySelector('pre code')).toBeNull();
  rerender(<ResponseReview question={question} solutionsReleased />);
  expect(container.querySelector('pre code')?.textContent).toBe(source);
});

it('keeps the code visible while a native dropdown saves its original option ID', () => {
  const { definition } = responseFixture('fields');
  if (definition.kind !== 'fields') throw Error('Expected field fixture');
  definition.fields[0] = { id: 'program', label: 'Choose the program', input: 'select', required: true,
    options: [{ id: 'first', label: block }, { id: 'second', label: 'None of these' }] };
  const onChange = vi.fn();
  const { container } = render(<ResponseInput questionId={responseQuestion} definition={definition} value={null} onChange={onChange} />);
  expect(container.querySelector('code')?.textContent).toBe(source);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'first' } });
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: { fields: { program: 'first' } } }));
});
