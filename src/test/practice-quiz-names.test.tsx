import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, cleanup } from "@testing-library/react";
import { useExamNameValidator } from "@/hooks/useExamNameValidator";
import { readSetupDraft, writeSetupDraft } from "@/lib/setup-draft";

const model = vi.hoisted(() => ({
  rows: [] as Array<{user_id:string; set_name:string; extraction_status:string}>,
  delay: false, release: () => {}, pattern:"",
}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  auth:{getUser:async()=>({data:{user:{id:"me"}}})},
  from:()=> {
    const eq:Record<string,string>={};
    return {
      select(){return this},
      eq(k:string,v:string){eq[k]=v;return this},
      async ilike(_:string,pattern:string){
        model.pattern=pattern;
        const data=model.rows.filter(row=>Object.entries(eq).every(([k,v])=>row[k as keyof typeof row]===v));
        if(model.delay)await new Promise<void>(resolve=>{model.release=resolve});
        return {data};
      },
    };
  },
}}));
const quiz={set_name:"Quiz_1%*",user_id:"me",extraction_status:"completed"};
beforeEach(()=>{
  vi.useFakeTimers();model.delay=false;
  model.rows=[quiz,{...quiz,user_id:"other"},{...quiz,set_name:"QuizA123"},
    ...["pending","failed","extracting"].map(extraction_status=>({...quiz,extraction_status}))];
});
afterEach(()=>{cleanup();vi.useRealTimers();sessionStorage.clear();});
it("releases an exact quiz name immediately after deletion even with abandoned, failed and other-owner sets",async()=>{
  const {result}=renderHook(()=>useExamNameValidator("practice_question_sets"));
  async function check(){
    await act(async()=>{result.current.checkName("  QUIZ_1%*  ");await vi.advanceTimersByTimeAsync(401);});
    return result.current.isDuplicate;
  }
  expect(await check()).toBe(true);
  expect(model.pattern).toBe("QUIZ\\_1\\%*");
  model.rows.shift();
  expect(await check()).toBe(false);
});
it("discards late duplicate reports and cancelled input",async()=>{
  const {result}=renderHook(()=>useExamNameValidator("practice_question_sets"));
  model.delay=true;
  await act(async()=>{result.current.checkName(quiz.set_name);await vi.advanceTimersByTimeAsync(401)});
  model.delay=false;
  model.rows.shift();
  await act(async()=>{result.current.checkName(quiz.set_name);await vi.advanceTimersByTimeAsync(401)});
  await act(async()=>model.release());
  expect(result.current.isDuplicate).toBe(false);
  act(()=>{result.current.checkName(quiz.set_name);result.current.checkName("")});
  expect(result.current.loading).toBe(false);
});
it("restores an old setup draft with one exact count",()=>{
  writeSetupDraft(sessionStorage,"me","create-practice:",{questionRange:[3,5],setName:"Old"});
  expect(readSetupDraft(sessionStorage,"me","create-practice:",{questionCount:10,freshQuestions:false,setName:""}))
    .toEqual({questionCount:4,freshQuestions:false,setName:"Old"});
});
