// @vitest-environment node
import { expect, it } from 'vitest';
import { alevelSnapshot } from './aqa-alevel-fixtures';
import { practice } from './aqa-alevel-runtime';

it('keeps visible readings separate from construction keys in the practice player', async () => {
  const values = [{x:0,y:0},{x:1,y:3},{x:2,y:4}];
  const grid = {chartType:'line', xLabel:'Time / s', yLabel:'Volume / cm³', domainX:[0,2],domainY:[0,4],series:[]};
  const read = {graphType:'interpretation',graphConfig:{...grid,series:[{id:'one',label:'Rate',data:values}]},
    interpretationFields:[{id:'max',type:'text',question:'Maximum volume?',correctAnswer:'4',marks:1}]};
  const plot = {graphType:'plotting',graphConfig:grid,plottingAnswer:{expectedPath:values,toleranceUnits:0.1}};
  const questions = [
    {question_type:'graph_interpretation',question_text:'Use the graph to find the maximum volume.',correct_answer:read},
    {question_type:'graph_plotting',question_text:'Plot the points (0,0), (1,3) and (2,4) and join them with straight lines.',correct_answer:plot}
  ].map((row,i)=>({...row,question_number:String(i+1),marks:1,subtopic:'Cells',difficulty_level:'easy'}));
  const result = await practice('generate-practice-questions',false,false,'paper_1',{
    snapshot:alevelSnapshot('short_practice'),questions,topics:['Cells'],
  });
  expect(result.set.extraction_status,result.errors.flat().map(String).join("\n")).toBe('completed');
  expect(result.calls.filter(c=>c.tools)).toHaveLength(1);
  const stored = result.writes.find(w=>w.table==='practice_questions' && w.op==='insert').value;
  expect(stored.map((r:any)=>r.question_type)).toEqual(['graph_interpretation','graph_plotting']);
  const [a,b]=stored.map((r:any)=>JSON.parse(r.correct_answer));
  expect(a.graphConfig.series[0].data).toEqual(values);
  expect(a.interpretationFields).toEqual(read.interpretationFields);
  expect(b.graphConfig.series).toEqual([]);
  expect(b.plottingAnswer.expectedPath).toEqual(values);
});
