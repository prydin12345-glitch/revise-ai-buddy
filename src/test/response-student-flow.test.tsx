import {afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import ExamInProgress from '@/pages/ExamInProgress';
import TakePracticeQuiz from '@/pages/TakePracticeQuiz';
import {responseFixture,responseQuestion as qid,responseParent as parent,responseUser as user} from '../../supabase/tests/response-foundation-fixtures';
const state=vi.hoisted(()=>({optional:false,question:null as any,snapshot:null as any,revision:0,calls:[] as any[],failSave:false,failMark:false,grade:false,answers:[] as any[]}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 auth:{getUser:async()=>({data:{user:{id:'33333333-3333-4333-8333-333333333333'}}}),getSession:async()=>({data:{session:{user:{id:'33333333-3333-4333-8333-333333333333'},access_token:'synthetic'}}})},
 from(table:string){const q:any={};for(const k of ['select','eq','ilike','single','maybeSingle','order','in','update','upsert','insert','delete','limit'])q[k]=()=>q;
 q.then=(resolve:any)=>Promise.resolve({data:table==='exams'?{title:'Response exam',subject_id:'Biology',insert_figures:state.optional?[{type:'passage',title:'Field notes',lines:['Samples were kept on ice.']}]:[]}:table==='practice_question_sets'?{set_name:'Response quiz',subject_id:'Biology',question_count:1}:table==='practice_question_answers'?state.answers:null,error:null}).then(resolve);return q;},
 functions:{invoke:async(name:string,{body}:any={})=>{
  state.calls.push({name,body});const question=()=>({...state.question,response_snapshot:{response:state.snapshot,revision:state.revision},...(state.grade?{response_key:state.question.testKey}:{})});
  if(name==='get-exam-questions' && state.optional)return{data:{
    questions:[{...question(),root_question_number:'1',topic_tag:'Polymers'},
      {id:'q2',question_number:'2',root_question_number:'2',question_type:'written',question_text:'Describe respiration.',marks:2}],
    choiceSections:[{id:'one',title:'Section A',answerCount:1,parentIds:['1','2']}],
    selectedParentIds:['1'],choiceTotalMarks:2,choiceRevision:1,
    existingAnswers:[],submission:{status:'in_progress'},isTeacher:false,timer:null,
  },error:null};
  if(name==='get-exam-questions')return{data:{questions:[question()],existingAnswers:[],submission:{status:'in_progress'},isTeacher:false,timer:null},error:null};
  if(name==='question-response'){
   if(body.action==='questions')return{data:{questions:[question()]},error:null};
   if(body.action==='save'){
    if(state.failSave)return{data:null,error:new Error('network unavailable')};
    state.snapshot=body.response;state.revision++;return{data:{response:state.snapshot,revision:state.revision},error:null};
   }
  }
  if(name==='grade-practice-question'){
   if(state.failMark)return{data:null,error:new Error('marking unavailable')};
   state.grade=true;
   if(state.question.question_type==='mcq')return{data:{score:1,isCorrect:true,feedback:'Correct!'},error:null};
   state.answers=[{question_id:state.question.id,answer_text:JSON.stringify(state.snapshot),score:2,submitted_at:'2026-10-01',is_correct:true}];return{data:{score:2,isCorrect:true,feedback:'2/2 marks.'},error:null};
  }
  return{data:{success:true},error:null};
 }}
}}));
vi.mock('@/hooks/use-toast',()=>({toast:vi.fn()}));
vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});
Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
Object.defineProperty(HTMLElement.prototype,'scrollTo',{configurable:true,value:vi.fn()});
const open=(practice=false)=>render(<MemoryRouter initialEntries={[`/test/${parent}`]}><Routes><Route path={practice?'/test/:setId':'/test/:examId'} element={practice?<TakePracticeQuiz/>:<ExamInProgress/>}/><Route path="/exam/:examId/review" element={<p>Review arrived</p>}/></Routes></MemoryRouter>);
function setup(kind:Parameters<typeof responseFixture>[0]='choice'){
 const f=responseFixture(kind);f.definition.resourceIds=[];state.question={id:qid,question_number:'1',question_number_int:1,question_type:'written',question_text:'Complete the response.',marks:2,response_definition:f.definition,testKey:f.key};return f;
}
afterEach(()=>{cleanup();Object.assign(state,{optional:false,question:null,snapshot:null,revision:0,calls:[],failSave:false,failMark:false,grade:false,answers:[]});sessionStorage.clear();vi.clearAllMocks();});
it('the real exam page saves a multi-tick envelope before submitting, with no legacy write',async()=>{
 setup();open();fireEvent.click(await screen.findByLabelText('Glucose'));fireEvent.click(screen.getByLabelText('Starch'));
 fireEvent.click(screen.getAllByRole('button',{name:/Submit exam/i})[0]);
 expect(await screen.findByLabelText('Glucose')).toBeChecked();
 expect(screen.getByLabelText('Starch')).toBeChecked();
 fireEvent.click(await screen.findByRole('button',{name:'Ready to submit'}));
 fireEvent.click(await screen.findByRole('button',{name:'Choose AI marking'}));
 await waitFor(()=>expect(state.calls.some(c=>c.name==='submit-exam')).toBe(true));
 expect(state.snapshot.value.selectedIds).toEqual(['a','b']);expect(state.calls.some(c=>c.name==='submit-student-answer')).toBe(false);
});
it('the real exam page blocks marking on failed grid save and restores its cells after remount',async()=>{
 setup('grid');state.failSave=true;const view=open();fireEvent.click(await screen.findByRole('checkbox',{name:'Is a polymer — DNA'}));
 await screen.findByRole('button',{name:'Retry saving'});
 fireEvent.click(screen.getAllByRole('button',{name:/Submit exam/i})[0]);fireEvent.click(await screen.findByRole('button',{name:'Ready to submit'}));
 fireEvent.click(await screen.findByRole('button',{name:'Choose AI marking'}));
 await waitFor(()=>expect(state.calls.filter(c=>c.name==='question-response').length).toBeGreaterThan(0));expect(state.calls.some(c=>c.name==='submit-exam')).toBe(false);
 view.unmount();state.failSave=false;open();expect(await screen.findByRole('checkbox',{name:'Is a polymer — DNA'})).toBeChecked();
});
it('the real practice page reads saved questions and marks the saved revision, never client answer text',async()=>{
 setup('cloze');open(true);fireEvent.change(await screen.findByLabelText('Tube X'),{target:{value:'glucose'}});
 fireEvent.click(screen.getByRole('button',{name:/Submit answer/i}));
 await waitFor(()=>expect(state.calls.some(c=>c.name==='grade-practice-question')).toBe(true));
 const request=state.calls.find(c=>c.name==='grade-practice-question');expect(request.body).toEqual({setId:parent,questionId:qid,responseRevision:1});
 expect(state.calls.some(c=>['generate-practice-questions','get-practice-questions'].includes(c.name))).toBe(false);
 await waitFor(()=>expect(screen.getByLabelText('Tube X')).toBeDisabled());expect(screen.getByText('Mark scheme')).toBeVisible();
});
it('practice failure retains the entered zero and never presents a fabricated grade',async()=>{
 setup('fields');state.failMark=true;open(true);fireEvent.change(await screen.findByLabelText('Tube X'),{target:{value:'0'}});fireEvent.click(screen.getByRole('button',{name:/Submit answer/i}));
 await waitFor(()=>expect(state.calls.some(c=>c.name==='grade-practice-question')).toBe(true));
 expect(screen.getByLabelText('Tube X')).toHaveValue('0');expect(screen.queryByText('Mark scheme')).toBeNull();expect(state.answers).toHaveLength(0);
});
it('practice does not attempt marking until an edited response has saved',async()=>{
 setup('cloze');state.failSave=true;open(true);fireEvent.change(await screen.findByLabelText('Tube X'),{target:{value:'glucose'}});await screen.findByRole('button',{name:'Retry saving'});
 fireEvent.click(screen.getByRole('button',{name:/Submit answer/i}));
 await waitFor(()=>expect(state.calls.some(c=>c.name==='question-response'&&c.body.action==='save')).toBe(true));expect(state.calls.some(c=>c.name==='grade-practice-question')).toBe(false);
 expect(sessionStorage.getItem(`response:v1:practice:${parent}:user:${user}:${qid}`)).toContain('glucose');
});

it('keeps structured drafts and solutions out of previews but includes the insert and all public resources', async () => {
  const { envelope, key } = setup('grid');
  state.optional = true;
  state.snapshot = envelope;
  state.question.response_key = key;
  state.question.correct_answer = 'PRIVATE solution';
  state.question.response_resources = [
    { id: 'data', kind: 'table', title: 'Sample data', columns: ['Time', 'Temperature'], rows: [['10 min', '4 °C']] },
  ];
  open();
  const view = await screen.findByRole('button', { name: /View Question 1, Polymers/ });
  fireEvent.click(screen.getByRole('button', { name: 'View Question 2' }));
  fireEvent.click(view);
  const title = screen.getByRole('heading', { name: 'Q1 Polymers' });
  await waitFor(() => expect(title).toHaveFocus());
  const gridCell = screen.getByRole('checkbox', { name: 'Is a polymer — DNA' });
  expect(gridCell).toBeDisabled();
  expect(gridCell).not.toBeChecked();
  expect(screen.getByText('4 °C')).toBeVisible();
  fireEvent.click(screen.getByText('View insert and figures'));
  expect(screen.getByText('Samples were kept on ice.')).toBeVisible();
  expect(screen.queryByText(/PRIVATE|Mark scheme|Hint/)).toBeNull();
  fireEvent.keyDown(title, { key: 'Escape' });
  expect(view).toHaveFocus();
  expect(state.calls.map(c => c.name)).toEqual(['get-exam-questions']);
  fireEvent.click(screen.getByRole('button', { name: 'Answer Q1' }));
  const saved = await screen.findByRole('checkbox', { name: 'Is a polymer — DNA' });
  expect(saved).toBeChecked();
  expect(saved).toBeEnabled();
});

it("rehydrates fractional practice awards and displays the exam-language review warning", async () => {
  state.question = { id: qid, question_number: "1", question_type: "short_answer", question_text: "Explain your reasoning.", marks: 2 };
  state.answers = [{ question_id: qid, answer_text: "An alternative.", score: 1.25, method_marks: 1, accuracy_marks: 0,
    submitted_at: "2026-10-01", is_correct: false, feedback: "⚠ [Examly] À vérifier. Le corrigé semble incohérent.\n\nBonne méthode." }];
  open(true);
  expect(await screen.findByText("1.25 / 2 marks")).toBeVisible();
  expect(screen.getByText("À vérifier. Le corrigé semble incohérent.")).toBeVisible();
  expect(screen.getByText("Bonne méthode.")).toBeVisible();
  expect(state.calls.some(c => c.name === "grade-practice-question")).toBe(false);
});

it('offers all four ordinary practice options, saves the selected letter and locks it after marking',async()=>{
 state.question={id:qid,question_number:'1',question_number_int:1,question_type:'mcq',marks:1,
   question_text:'Which organelle carries out photosynthesis?',options:['Nucleus','Chloroplast','Ribosome','Vacuole']};
 open(true);
 const options=await screen.findAllByRole('radio');
 expect(options).toHaveLength(4);
 const selected=screen.getByRole('radio',{name:/Chloroplast/});
 fireEvent.click(options[0]);fireEvent.click(selected);
 expect(selected).toBeChecked();expect(options[0]).not.toBeChecked();
 fireEvent.click(screen.getByRole('button',{name:/Submit answer/i}));
 await waitFor(()=>expect(state.calls.find(c=>c.name==='grade-practice-question')?.body)
   .toMatchObject({setId:parent,questionId:qid,answerText:'B'}));
 await waitFor(()=>expect(selected).toBeDisabled());
 expect(selected).toBeChecked();
});
