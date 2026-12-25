// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { answerDisclosureDefects } from '../functions/_shared/question-disclosure';
import { validateQuestionCandidates, type CandidatePart } from '../functions/_shared/question-contract-validator';
import { boundaryHandler, extract } from './aqa-alevel-runtime';
import { identity, mixedFrenchPaper } from './international-french-fixture';

const first = { id: 'private', question_number: '3(a)', marks: 2,
  question_text: 'Calculer la probabilité $P(A)$.', correct_answer: '$P(A) = 0{,}4 \\times 0{,}08 = 0{,}032$.' };
const second = { id: 'later', question_number: '3(b)', marks: 2,
  question_text: 'En déduire la probabilité de l’événement contraire.', correct_answer: '0,968' };
const task = 'On admet que la probabilité de cet événement est de 0,032. Calculer la probabilité contraire.';
function issues(overrides: Partial<CandidatePart>, a: CandidatePart = first) {
  return answerDisclosureDefects([a, {...second, ...overrides}]);
}
describe('paper-wide answer disclosures', () => {
  it.each([
    task, 'On a $P(A)=0.032$. Calculer le complément.',
    'Given $P(A)=3.2\\%$, calculate the expected frequency.',
    'Si $P(A)=\\frac{4}{125}$, calcula el valor esperado.',
    'The answer to question 3(a) was 0.032. Calculate the complement.',
    'Using the result in part (a), 0.032, calculate the complement.',
  ])('identifies a stated result without writing it to a diagnostic: %s', question_text => {
    const defects = issues({question_text});
    expect(defects).toMatchObject([{code:'answer_disclosure',partId:'later'}]);
    expect(defects[0].detail).not.toContain('032');
  });
  it.each([
    {diagram_config:{annotations:[{text:'P(A) = 0.032'}]}},
    {diagramConfig:{nodes:[{label:'P(A) = 0.032'}]}},
    {chart_data:{datasets:[{label:'P(A)',data:[{x:10,y:0.032}]}]}},
    {table_data:{headers:['Event','P(A)'],rows:[['Initial',0.032]]}},
    {table_data:{columns:['Event','Probability'],rows:[['P(A)','0,032']]}},
    {options:['The answer to 3(a) is 0.032','No solution','Always true','Never true']},
    {question_latex:'P(A) = 0.032'},
  ])('checks student-visible statements in another question and its resources', extra => {
    expect(issues({...extra, question_number:'4'})).toMatchObject([{partId:'later'}]);
  });
  it('uses the key of the source MCQ, never the option index', () => {
    const option = { ...first, question_type:'mcq', options:['0.32','0.032','0.04','0.07'], correct_answer:'B' };
    expect(issues({question_text:task}, option)).toHaveLength(1);
    expect(issues({question_text:task}, {...option,correct_answer:'C'})).toHaveLength(0);
  });
  it('traces a textual answer from a different group, including reversed database order', () => {
    const rows = [{question_number:'1',marks:1,question_text:'Name the capital of France.',correct_answer:'Paris'},
      {question_number:'8',marks:2,question_text:'The capital of France is Paris. Describe its location.',correct_answer:'North of centre.'}];
    expect(answerDisclosureDefects(rows.reverse())).toMatchObject([{partId:'8'}]);
  });
  it('preserves an authoritative insert and directs repair to the task it solves', () => {
    const sharedResources = [{paragraphs:['Result: P(A) = 0.032.']}];
    const result = validateQuestionCandidates([first,second],{sharedResources});
    expect(result.defects).toMatchObject([{partId:'private',code:'answer_disclosure'}]);
    expect(result.failedGroupIds).toEqual(['3']);
    expect(sharedResources[0].paragraphs).toEqual(['Result: P(A) = 0.032.']);
  });
  it.each([
    'If you did not obtain an answer to part (a), use 0.032. Calculate the expected value.',
    'For the rest of this question, take P(A) = 0.032. Calculate the mean.',
    'Si vous n’avez pas trouvé le résultat, utiliser P(A) = 0,032. Calculer le complément.',
    'Si no has obtenido un resultado, use P(A) = 0,032. Calcular la media.',
    'Using your answer to part (a), calculate the complement.',
    'In a separate trial P(B) = 0.032. Calculate the variance.',
    'A sample weighs 0.032 kg. Determine its density.',
    'Given P(A) = 0.0325, find the expected value.',
  ])('keeps a legitimate linked task or independent input: %s', question_text => {
    expect(issues({question_text})).toEqual([]);
  });
  it.each(['Show that', 'Verify that', 'Montrer que', 'Demostrar que'])('allows an intentional %s target', command => {
    expect(issues({question_text:task}, {...first,question_text:command+' P(A) = 0.032.'})).toEqual([]);
  });
  it('does not inspect private rubric values, metadata, coordinates, or confuse operands with results', () => {
    expect(issues({diagram_config: {points:[{x:0.032,y:0.032}], private_key:'P(A) = 0.032'},
      correct_answer: 'P(A) = 0.032'})).toEqual([]);
    expect(issues({question_text:'P(A) = 0.08. Calculate the variance.'})).toEqual([]);
    expect(issues({question_text:'P(A) = 0.032. Calculate the expected value.'},
      {...first,question_text:'Given P(A) = 0.032, explain why this may be an underestimate.'})).toEqual([]);
  });
});

it('uses one existing group repair, then rechecks edited questions at publication', async () => {
  const {rows,snapshot} = await mixedFrenchPaper();
  const replacement = structuredClone(rows.slice(0,3));
  const result = await extract({
    mutate(parts) {
      const question_text = 'La réponse à la question 1(a) est 7. ' + parts[1].task;
      Object.assign(parts[1], {task:question_text, question_text});
    },
    repair: () => ({parts:replacement}),
  }, 'full_mock', 'paper_1', {subject:identity.subject,rows,snapshot});
  expect(String(result.error ?? '')).toBe('');
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(1);
  expect(JSON.stringify(result.generationCalls[0].messages)).toContain('fenced block');
  expect(JSON.stringify(result.repairCalls[0].messages)).toContain('answer_disclosure');
  const publish = async (edited:boolean) => {
    const drafts = structuredClone(result.drafts);
    if (edited) drafts[3].question_text = 'La réponse à la question 1(a) est 7. '+drafts[3].question_text;
    const handler = await boundaryHandler('publish-exam', drafts, 'full_mock', 'paper_1', snapshot, [], false, {
      status:'draft',subject_id:identity.subject,
    });
    const response = await handler.run({draftId:'exam'});
    expect(response.status, await response.clone().text()).toBe(edited ? 422 : 200);
    expect(handler.writes.some(w => w.table === 'exam_questions')).toBe(!edited);
  };
  await publish(false);
  await publish(true);
});

it('checks embedded tables, scalar results and labelled approximations', () => {
  for (const question_text of [
    '| Event | Value |\n|---|---|\n|P(A)|0.032|\nCalculate the complement.',
    '<table><tr><th>Quantity</th><th>Value</th></tr><tr><td>P(A)</td><td>0.032</td></tr></table>',
    'La probabilité est $P(A) \\approx 0{,}032$. Calculer le complément.',
    'La loi binomiale a pour paramètres n = 100 et p = 0,032. Calculer son espérance.',
  ]) expect(issues({question_text}),question_text).toHaveLength(1);
  expect(issues({question_text:'Take x = 42. Estimate the total.'},
    {...first,question_text:'Find x.',correct_answer:'42'})).toHaveLength(1);
});

it('distinguishes readings from results, and does not mistake a new quantity after a reference for the old answer', () => {
  const reading = {...first,question_text:'Read the temperature at noon from the chart.',correct_answer:'27',
    chart_data:{datasets:[{label:'Temperature',data:[{x:12,y:27}]}]}};
  expect(answerDisclosureDefects([reading])).toEqual([]);
  expect(issues({question_text:'Using your answer to part (a), estimate the cost of 7 items.'},
    {...first,question_text:'Calculate the cost per item.',correct_answer:'7'})).toEqual([]);
  expect(issues({question_text:'Pour la suite, on prendra P(A) = 0,032. Calculer le complément.'})).toEqual([]);
  const stock = {...first,question_text:'Calculate the rise in stock units.', correct_answer:'260 − 80 = 180 units.',
    diagram_config:{datasets:[{label:'Stock',data:[{x:0,y:180},{x:1,y:80},{x:2,y:260}]}]}};
  expect(answerDisclosureDefects([stock])).toEqual([]);
});

it('accepts an MCQ that needs a measurement and still stops an explicit key for it', () => {
  const reading = { ...first, question_type:'mcq', question_text:'Which volume was measured at 10 s?',
    options:['1 mL','2 mL','3 mL','4 mL'], correct_answer:'2 mL',
    diagram_config:{headers:['Time','Volume'],rows:[[0,0],[10,2],[20,4]]} };
  expect(answerDisclosureDefects([reading])).toEqual([]);
  expect(answerDisclosureDefects([reading], [{caption:'Answer to Q3(a) = 2 mL'}])).toHaveLength(1);
});
