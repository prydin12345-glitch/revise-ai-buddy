// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {isTrueFalsePair,markSingleChoice,singleChoiceKey} from '../functions/_shared/single-choice-marking';
import {boundaryHandler} from './aqa-alevel-runtime';
import {mixedFrenchPaper} from './international-french-fixture';
const question={question_type:'mcq',marks:1,options:['$40\\,\\mu\\mathrm{F}$','$80\\,\\mu\\mathrm{F}$','$160\\,\\mu\\mathrm{F}$','$320\\,\\mu\\mathrm{F}$'],correct_answer:'80\\,μF'};
describe('single-select physics marking uses the unique saved option',()=>{
  it.each(['B','$80\\,\\mu\\mathrm{F}$','80 µF','80\\,μF'])('marks an equivalent selected option without a provider: %s',answer=>{
    expect(markSingleChoice(question,answer)).toMatchObject({score:1,isCorrect:true});
  });
  it.each(['A','','A and B','80 mF'])('marks an incorrect or ambiguous response as zero: %s',answer=>{
    expect(markSingleChoice(question,answer)).toMatchObject({score:0,isCorrect:false});
  });
  it('distinguishes upper/lower case unit prefixes and variables',()=>{
    const q={options:['1 mF','1 MF','1 μF','1 nF'],correct_answer:'1 MF'};
    expect(markSingleChoice(q,'A').score).toBe(0);expect(markSingleChoice(q,'B').score).toBe(1);
    expect(markSingleChoice({options:['$r$','$R$','$r^2$','$R^2$'],correct_answer:'R'},'B').score).toBe(1);
  });
  it('retains the bare A-D choice safeguard after preserving symbol case',()=>{
    expect(()=>singleChoiceKey({options:['A','B','C','D'],correct_answer:'B'})).toThrow(/descriptive option/);
  });
  it('refuses equivalent duplicate choices instead of choosing the first',()=>{
    expect(()=>singleChoiceKey({options:['$R$','R','$2R$','$4R$'],correct_answer:'R'})).toThrow(/distinct/);
    expect(()=>singleChoiceKey({options:['N A⁻¹ m⁻¹','$N\\,A^{-1}\\,m^{-1}$','T s','Wb'],correct_answer:'A'})).toThrow(/distinct/);
  });
  it('refuses conflicting answer declarations instead of awarding zero',()=>{
    expect(()=>singleChoiceKey({...question,correct_answer:'B\n\nCorrect answer: C'})).toThrow(/matching private key/);
  });
});


it.each(['B\nA','B\nCorrect answer C','B\nOption C is correct'])('does not mark using a conflicting short private key: %s',key=>{
  expect(()=>markSingleChoice({...question,correct_answer:key},'B')).toThrow(/matching private key/);
});

describe('explicitly planned true/false items', () => {
  it('publishes accepted single-select aliases as markable selections, including the planned binary item', async () => {
    const { rows, snapshot } = await mixedFrenchPaper();
    rows[0].question_type = 'multiple choice';
    rows[1].question_type = 'mcq_single';
    const handler = await boundaryHandler('publish-exam', rows, 'full_mock', 'paper_1', snapshot,
      [], false, { status: 'draft', subject_id: snapshot.subject_name });
    const result = await handler.run({ draftId: 'exam' });
    expect(result.status, await result.clone().text()).toBe(200);
    const stored = handler.writes.find(write => write.table === 'exam_questions')!.value;
    expect(stored.slice(0, 2)).toMatchObject([
      { question_type: 'mcq', options: ['5', '7', '9', '12'] },
      { question_type: 'mcq', options: ['Vrai', 'Faux'] },
    ]);
    expect(markSingleChoice(stored[0], 'B', 'fr').score).toBe(1);
    expect(markSingleChoice(stored[1], 'A', 'fr', true).score).toBe(1);
  });
  it.each([['Faux','Vrai'], ['True','False'], ['VERDADERO','FALSO'], ['Falsch','Wahr']])(
    'uses the saved order and unique key for %s and %s', (first,second) => {
      const row = {options:[first,second],correct_answer:second};
      expect(isTrueFalsePair(row.options)).toBe(true);
      expect(() => singleChoiceKey(row)).toThrow(/four/);
      for (const answer of ['b', second]) expect(markSingleChoice(row,answer,'fr',true).score).toBe(1);
      for (const answer of ['a',first,'B ou A','C','']) expect(markSingleChoice(row,answer,'fr',true).score).toBe(0);
      expect(() => singleChoiceKey({...row,correct_answer:'C'},true)).toThrow(/private key/);
    });
  it.each([['True','Faux'], ['Vrai','Vrai'], ['one','two'], ['True','False','Neither','Both']])(
    'rejects an invalid pair beginning %s, %s', (...options) => {
      expect(() => singleChoiceKey({ options, correct_answer:'A' }, true)).toThrow(/true.*false/);
    });
});
