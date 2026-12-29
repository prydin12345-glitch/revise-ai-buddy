// @vitest-environment node
import {build} from 'esbuild';
import vm from 'node:vm';
import {describe,expect,it} from 'vitest';
import {prepareProfileSave} from '../functions/_shared/profile-builder-service';
import {snapshotTemplate} from '../functions/_shared/profile-template-context';
import {templateFixture} from './profile-builder-fixtures';
const exam='80000000-0000-4000-8000-000000000001',user='80000000-0000-4000-8000-000000000002';
function profileContext(t: ReturnType<typeof templateFixture>){
  const proposal={proposalVersion:1 as const,promptVersion:1,origin:'model_knowledge_ai' as const,template:t,evidence:null,evidenceVersion:null,presetId:null,profileSettings:null};
  const saved=prepareProfileSave(proposal,t);
  return {context_version:2,resolved_by:'server',subject_name:t.identity.subject,exam_board:'AQA',educational_tier:'level3',assessment_tier:'not_tiered',profile_template:snapshotTemplate({...saved.settings,profile_template:saved.context})};
}
function snapshot(binary=false){
  const t=templateFixture();
  t.identity={country:'GB',educationSystem:'UK',stage:'Secondary',qualification:'A-level',subject:'Physics',organisation:'AQA',course:'7408',component:'7408/2',specificationVersion:'Not verified',tier:'not_tiered'};
  t.marks=1;t.durationMinutes=10;t.topics=['Capacitors'];t.calculator='allowed';
  t.sections=[{id:'practice',title:'Original software fixture',groups:[{id:'one',parts:[{id:'part',topic:'Capacitors',marks:1,response:'mcq_single',...(binary?{mcqStyle:'true_false' as const}:{}),demand:'AO2',resource:'none'}]}]}];
  return profileContext(t);
}
interface GuidedMarkingFixture {
  context: ReturnType<typeof profileContext>;
  figures: unknown[];
  rows: Array<{id:string;question_number:string;question_type:string;marks:number;question_text:string;correct_answer:string}>;
}
async function handler(name:'submit-exam'|'grade-practice-question',options:{newQuiz?:boolean;binaryPaper?:boolean;answer?:string;correct?:string;choices?:string[];foreign?:boolean;saveFailure?:boolean;forgedContext?:boolean;physicsContext?:'new'|'legacy'|'client';guided?:GuidedMarkingFixture}={}){
  const calls:any[]=[],writes:any[]=[],filters:any[]=[],fetches:any[]=[],requests:any[]=[];
  const context=options.guided?.context ?? (options.physicsContext ? {context_version:2,resolved_by:options.physicsContext==='client'?'client':'server',subject_name:'Physics',course_id:'physics-fixture',
    ...(options.physicsContext==='legacy'?{}:{physics_generation_version:1})} : snapshot(options.binaryPaper));
  if(options.newQuiz)(context as any).practice_mcq_version=1;
  if(options.forgedContext)(context as any).resolved_by='client';
  const row={id:'part',question_number:'1',question_type:'mcq',marks:1,question_text:'Which capacitance is correct?',options:options.choices??['$40\\,\\mu\\mathrm{F}$','$80\\,\\mu\\mathrm{F}$','$160\\,\\mu\\mathrm{F}$','$320\\,\\mu\\mathrm{F}$'],correct_answer:options.correct??'80\\,μF'};
  const client={auth:{getUser:async()=>({data:{user:{id:user}},error:null})},
    rpc:async(name:string,args:any)=>{calls.push({name,args});if(name==='exam_access_info')return {data:{hasAccess:!options.foreign,isOwner:false,isManager:false,isAssigned:true,gradesReleased:false,deadline:null},error:null};if(name==='claim_exam_responses')return {data:{state:'claimed',token:'lease'}};if(name==='reserve_ai_request')return {data:{allowed:true,usedToday:1,usedInBurstWindow:1}};if(name==='finish_exam_responses')return {data:{totalScore:1,totalMarks:1}};return {data:null,error:null};},
    from(table:string){let op='select',value:any;const q:any={};for(const method of ['select','update','insert','upsert','eq','single','maybeSingle','order','in'])q[method]=(...args:any[])=>{if(['update','insert','upsert'].includes(method)){op=method;value=args[0];writes.push({table,op,value});}if(method==='eq')filters.push({table,column:args[0],value:args[1]});return q;};
      q.then=(resolve:any,reject:any)=>{let data:any=null;
        if(table==='exams')data={id:exam,user_id:'teacher',assigned_by:'teacher',subject_id:'Physics',title:'Original software marking fixture',generation_context:context,insert_figures:options.guided?.figures};
        if(table==='exam_questions')data=options.guided?.rows ?? [row];
        if(table==='student_answers')data=options.guided
          ? options.guided.rows.filter(question=>question.question_number.endsWith('(a)'))
            .map(question=>({question_id:question.id,answer_text:'My supported comparison.'}))
          : [{question_id:row.id,answer_text:options.answer??'B'}];
        if(table==='exam_submissions'&&op==='update')data={id:'submission'};
        if(table==='question_response_contracts')data=[];
        if(table==='practice_question_sets')data=options.foreign?null:{id:'set',subject_id:'Physics',generation_context:context};
        if(table==='practice_questions')data=row;if(table==='practice_question_answers')data=op==='select'?[{is_correct:true}]:null;
        const error=options.saveFailure&&table==='practice_question_answers'&&op==='upsert'?{message:'Original synthetic save failure'}:null;
        return Promise.resolve({data,error}).then(resolve,reject);};return q;}};
  const result=await build({entryPoints:['supabase/functions/'+name+'/index.ts'],bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'synthetic-runtime',setup(b){
    b.onResolve({filter:/^https:\/\//},args=>({path:args.path,namespace:'runtime'}));
    b.onLoad({filter:/.*/,namespace:'runtime'},args=>({loader:'js',contents:args.path.includes('supabase-js')?'export const createClient=()=>globalThis.client;':args.path.includes('server.ts')?'export const serve=h=>{globalThis.handler=h;};':''}));
  }}]});
  const runtime:any={client,console:{log(){},warn(){},error(){}},Request,Response,Headers,AbortSignal,crypto,Deno:{env:{get:(key:string)=>key==='LOVABLE_API_KEY'&&!options.guided?undefined:'synthetic'}},fetch:async(...args:any[])=>{
    fetches.push(args);
    if (!options.guided) throw Error('Paid calls are blocked');
    requests.push(JSON.parse(args[1].body));
    return new Response(JSON.stringify({choices:[{message:{tool_calls:[{function:{arguments:JSON.stringify({score:1,feedback:'Evidence linked.',isCorrect:false})}}]}}]}));
  }};
  vm.runInNewContext(result.outputFiles[0].text,runtime);
  return {calls,writes,filters,fetches,requests,run:(extra:any={})=>runtime.handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer synthetic','Content-Type':'application/json'},body:JSON.stringify({examId:exam,questionId:row.id,setId:'set',answerText:options.answer??'B',...extra})}))};
}
describe('actual protected-profile MCQ handlers',()=>{
  it.each(['submit-exam','grade-practice-question'] as const)('%s marks the saved mathematical option without provider configuration',async(name)=>{
    const h=await handler(name),r=await h.run();expect(r.status).toBe(200);expect(h.fetches).toHaveLength(0);
    if(name==='submit-exam'){
      const finish=h.calls.find(c=>c.name==='finish_exam_responses');expect(JSON.stringify(finish.args)).toContain('"score":1');expect((await r.json()).totalScore).toBeNull();
    }else{expect(await r.json()).toMatchObject({score:1,isCorrect:true});expect(h.filters).toContainEqual({table:'practice_question_sets',column:'user_id',value:user});}
  });
  it.each(['submit-exam','grade-practice-question'] as const)('%s marks a wrong answer zero deterministically',async(name)=>{
    const h=await handler(name,{answer:'A'}),r=await h.run();expect(r.status).toBe(200);expect(h.fetches).toHaveLength(0);
    if(name==='submit-exam')expect(JSON.stringify(h.calls.find(c=>c.name==='finish_exam_responses').args)).toContain('"score":0');
    else expect(await r.json()).toMatchObject({score:0,isCorrect:false});
  });
  it.each(['submit-exam','grade-practice-question'] as const)('%s rejects an ambiguous duplicate key before marking or saving',async(name)=>{
    const h=await handler(name,{choices:['R','$R$','2R','4R'],correct:'R'}),r=await h.run();expect(r.status).toBeGreaterThanOrEqual(400);expect(h.fetches).toHaveLength(0);
    expect(h.calls.some(c=>c.name==='finish_exam_responses')).toBe(false);expect(h.writes.some(w=>w.table==='practice_question_answers')).toBe(false);
  });
  it.each(['submit-exam','grade-practice-question'] as const)('%s rejects a forged profile snapshot and preserves ownership',async(name)=>{
    const h=await handler(name,{forgedContext:true}),r=await h.run();expect(r.status).toBeGreaterThanOrEqual(400);expect(h.fetches).toHaveLength(0);
    const denied=await handler(name,{foreign:true});expect((await denied.run()).status).toBeGreaterThanOrEqual(400);
  });
  it('keeps a failed practice persistence attempt retryable instead of reporting a saved mark',async()=>{
    const h=await handler('grade-practice-question',{saveFailure:true});expect((await h.run()).status).toBeGreaterThanOrEqual(400);expect(h.fetches).toHaveLength(0);
  });
  it('rejects forged self marks on a protected-profile MCQ',async()=>{
    const h=await handler('submit-exam');expect((await h.run({selfMarkScores:{part:1}})).status).toBe(400);expect(h.fetches).toHaveLength(0);expect(h.calls.some(c=>c.name==='finish_exam_responses')).toBe(false);
  });
});

function guidedMarkingFixture(): GuidedMarkingFixture {
  const template=templateFixture();
  template.identity={country:'GB',educationSystem:'UK',stage:'Secondary',qualification:'A-level',subject:'Physics',organisation:'AQA',course:'7408',component:'7408/2',specificationVersion:'Not verified',tier:'not_tiered'};
  template.mode='short_practice';
  template.marks=8;
  template.durationMinutes=15;
  const topics=['Thermal energy transfer','Evaporation'];
  const titles=['Cooling investigation','Evaporation investigation'];
  template.topics=topics;
  template.sections=titles.map((title,index)=>({id:`section-${index+1}`,title,groups:[{
    id:`group-${index+1}`,
    parts:['a','b'].map(part=>({id:`${index+1}-${part}`,topic:topics[index],marks:2,response:'short_answer',demand:'AO2',resource:'none'})),
  }]}));
  const context=profileContext(template);
  const figures=titles.map((title,index)=>({
    figureNumber:String(index+1),displayLabel:`Booklet Investigation ${index===0?'A':'B'}`,stimulusVersion:1,
    stimulusScope:{kind:'section',id:`section-${index+1}`,title},stimulusPartIds:[`${index+1}-a`,`${index+1}-b`],
    title,type:'data_table',columns:index===0?['Time (min)','Copper temperature (°C)']:['Time (min)','Water mass (g)'],
    rows:index===0?[[0,71],[5,50],[10,41]]:[[0,110],[5,95],[10,83]],
  }));
  const rows=titles.flatMap((_title,index)=>['a','b'].map(part=>({
    id:`${index+1}-${part}`,question_number:`${index+1}(${part})`,question_type:'short_answer',marks:2,
    question_text:`Explain the change in the recorded values in ${figures[index].displayLabel}.`,
    correct_answer:'Describe the fall and support the observation using two readings.',
  })));
  return {context,figures,rows};
}

it('marks from the student-visible materials assigned to each guided part',async()=>{
  const h=await handler('submit-exam',{guided:guidedMarkingFixture()});
  expect((await h.run()).status).toBe(200);
  expect(h.requests).toHaveLength(2);
  const first=h.requests[0].messages[1].content;
  const second=h.requests[1].messages[1].content;
  expect(first).toContain('Copper temperature (°C)');
  expect(first).toContain('[[0,71],[5,50],[10,41]]');
  expect(first).not.toContain('Water mass (g)');
  expect(second).toContain('Water mass (g)');
  expect(second).not.toContain('Copper temperature (°C)');
  expect(h.calls.some(call=>call.name==='finish_exam_responses')).toBe(true);
});

it('releases the marking claim before a paid call if a guided table is malformed',async()=>{
  const guided=guidedMarkingFixture();
  guided.figures[0]={...guided.figures[0] as object,rows:[[0,71],[5],[10,41]]};
  const h=await handler('submit-exam',{guided});
  expect((await h.run()).status).toBe(503);
  expect(h.requests).toHaveLength(0);
  expect(h.calls.some(call=>call.name==='finish_exam_responses')).toBe(false);
  expect(h.calls.some(call=>call.name==='fail_exam_marking')).toBe(true);
});

describe('actual versioned Physics MCQ handlers without a profile template',()=>{
  const choices=['12.0 W','24.0 W','30.0 W','48.0 W'];
  const correct=JSON.stringify({answer:'24.0 W',worked_solution:'Power = 12.0 V × 2.00 A = 24.0 W.',calculation_checks:[{
    label:'power',inputs:[{name:'v',value:'12.0',unit:'V',source:'stem',quote:'12.0 V'},{name:'i',value:'2.00',unit:'A',source:'stem',quote:'2.00 A'}],
    expression:{op:'multiply',args:[{input:'v'},{input:'i'}]},result:{value:'24.0',unit:'W',significant_figures:3},answer_quote:'24.0 W',working_quote:'24.0 W',
  }]});
  it.each(['submit-exam','grade-practice-question'] as const)('%s resolves the private numerical envelope deterministically',async(name)=>{
    const h=await handler(name,{physicsContext:'new',choices,correct}),r=await h.run();
    expect(r.status).toBe(200);expect(h.fetches).toHaveLength(0);
    if(name==='submit-exam')expect(JSON.stringify(h.calls.find(c=>c.name==='finish_exam_responses').args)).toContain('"score":1');
    else expect(await r.json()).toMatchObject({score:1,isCorrect:true});
  });
  it.each(['submit-exam','grade-practice-question'] as const)('%s returns a clean option for a wrong selection',async(name)=>{
    const h=await handler(name,{physicsContext:'new',choices,correct,answer:'A'}),r=await h.run();
    expect(r.status).toBe(200);expect(h.fetches).toHaveLength(0);
    const result=name==='submit-exam'?JSON.stringify(h.calls.find(c=>c.name==='finish_exam_responses').args):JSON.stringify(await r.json());
    expect(result).toContain('"score":0');expect(result).toContain('B) 24.0 W');expect(result).not.toContain('calculation_checks');expect(result).not.toContain('worked_solution');
  });
  it.each(['submit-exam','grade-practice-question'] as const)('%s stops an ambiguous private key before saving marks',async(name)=>{
    const h=await handler(name,{physicsContext:'new',choices:['24.0 W','$24.0 W$','30.0 W','48.0 W'],correct}),r=await h.run();
    expect(r.status).toBeGreaterThanOrEqual(400);expect(h.fetches).toHaveLength(0);
    expect(h.calls.some(c=>c.name==='finish_exam_responses')).toBe(false);expect(h.writes.some(w=>w.table==='practice_question_answers')).toBe(false);
  });
  it.each(['legacy','client'] as const)('preserves %s Physics practice marking policy',async(physicsContext)=>{
    const h=await handler('grade-practice-question',{physicsContext,choices,correct:'B'}),r=await h.run();
    expect(r.status).toBeGreaterThanOrEqual(400);expect(await r.json()).toMatchObject({error:'LOVABLE_API_KEY not configured'});
    expect(h.fetches).toHaveLength(0);expect(h.writes.some(w=>w.table==='practice_question_answers')).toBe(false);
  });
  it('preserves historical Physics exam MCQ keys',async()=>{
    const h=await handler('submit-exam',{physicsContext:'legacy',choices,correct:'B'}),r=await h.run();
    expect(r.status).toBe(200);expect(h.fetches).toHaveLength(0);expect(JSON.stringify(h.calls.find(c=>c.name==='finish_exam_responses').args)).toContain('"score":1');
  });
});

it.each([{physicsContext:'legacy' as const},{binaryPaper:true}])('marks a new four-choice quiz independently of its full-paper layout %o',async setup=>{
 const h=await handler('grade-practice-question',{...setup,newQuiz:true,choices:['Nucleus','Chloroplast','Ribosome','Vacuole'],correct:'B',answer:'B'});
 const response=await h.run();
 expect(response.status).toBe(200);
 expect(await response.json()).toMatchObject({score:1,isCorrect:true});
 expect(h.fetches).toHaveLength(0);
 expect(h.writes.filter(w=>w.table==='practice_question_answers')).toHaveLength(1);
});
