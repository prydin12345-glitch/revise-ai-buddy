import "./qa-launch";
import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {addSubject,editSubject,emptySetup,setupRows} from "@/lib/account-setup";
import {CUSTOM,NO_AUTHORITY} from "@/lib/study-defaults";
import {generationDefaults} from "@/lib/generation-defaults";
import {resolveProfileContext} from "@/lib/profile-context";
import {examProfileDisplay} from "@/lib/exam-profile-display";
import {CurriculumPromptModal} from "@/components/exam/CurriculumPromptModal";
import {getRegionBoards} from "@/lib/board-level-mapping";
import {EditSubjectModal} from "@/lib/EditSubjectModal";
import {resolveProfileContext as resolveServer,toStoredGenerationContext} from "../../supabase/functions/_shared/profile-context";
import {profileLanguageInstructions,profileMarkingFetch} from "../../supabase/functions/_shared/profile-language";

const preferences={curriculum_region:"GB",preferred_exam_board:"edexcel",preferred_educational_level:"level2_gcse",language:"fr"};
const subject={subject_name:"Environmental Studies",id:"one",exam_board:"aqa",educational_tier:"level3_a_level"};
const named={...subject,profile_name:"Paper 1",question_count:20,topics:[]};
vi.mock("@/hooks/useUserPreferences",()=>({useUserPreferences:()=>({preferences:{curriculum_region:"FR"}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
const client=(profile:unknown=null)=>{
  const db:Record<string,unknown>={user_preferences:preferences,user_subjects:subject,subject_exam_profiles:profile};
  return {from:(table:string)=>{
    const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:db[table],error:null})};
    return query;
  }};
};
afterEach(cleanup);

it("normalises custom inputs and no-authority without inventing exams",()=>{
  const draft=addSubject(addSubject(emptySetup,"Environmental Studies","bio"),"Writing");
  const first=editSubject(draft,"Environmental Studies",{board:CUSTOM,customBoard:" My college ",level:CUSTOM,customLevel:" Diploma ",exams:[" First "," "]});
  expect(setupRows(editSubject(first,"Writing",{board:NO_AUTHORITY,level:"level2_gcse"}))).toMatchObject([
    {exam_board:"My college",educational_tier:"Diploma",exams:["First"]},
    {exam_board:null,educational_tier:"level2_gcse",exams:[]},
  ]);
});

it("distinguishes name-only profiles from saved templates and disables them in the shared chooser",()=>{
  const select=vi.fn();
  expect(examProfileDisplay(named).mode).toBe("Not finished");
  render(<CurriculumPromptModal open onOpenChange={vi.fn()} subjectName="Environmental Studies" subjectColor="#112233"
    profiles={[named]} masterTopics={[]} onSelectProfile={select} onPracticeAll={vi.fn()} onStandardMode={vi.fn()}/>);
  const option=screen.getByRole('button',{name:/Not finished/});
  expect(option).toBeDisabled();
  fireEvent.click(option);expect(select).not.toHaveBeenCalled();
  expect(examProfileDisplay({...named,topics:["Cells"]}).mode).not.toBe("Not finished");
  expect(examProfileDisplay({...named,paper_blueprint:{sections:[{}]}}).mode).not.toBe("Not finished");
});

it.each([true,false])("blocks direct generation from a name alone on client and server, practice=%s",async practice=>{
  const args={subjectName:"Environmental Studies",userId:"owner",profileId:named.id,practice};
  expect(resolveProfileContext({...args,profile:named}).configurationError).toMatch(/Not finished/);
  await expect(resolveServer(client(named),args)).rejects.toMatchObject({status:422,message:expect.stringContaining("Not finished")});
});

it("offers worldwide boards before curriculum selection and omits AQA in the France editor",()=>{
  expect(getRegionBoards(null).map(b=>b.id)).toEqual(["cie","ib","other"]);
  render(<EditSubjectModal open subject={subject} onOpenChange={vi.fn()} onSaved={vi.fn()}/>);
  const select=within(screen.getByRole("combobox"));
  expect(screen.queryByLabelText("Custom exam authority")).toBeNull();
  expect(select.queryByRole("option",{name:"AQA"})).toBeNull();
  expect(select.getByRole("option",{name:/Cambridge International/})).toBeVisible();
  expect(select.getByRole("option",{name:/International Baccalaureate/})).toBeVisible();
});

it.each([true,false])("keeps profile, subject and account defaults distinct and freezes the exam language, practice=%s",async practice=>{
  const args={subjectName:"Environmental Studies",userId:"owner",practice};
  expect(generationDefaults([subject],"Environmental Studies",preferences)).toMatchObject({board:"aqa",level:"level3_a_level"});
  expect(generationDefaults([subject],"Philosophy",preferences)).toMatchObject({board:"edexcel",level:"level2_gcse"});
  const row={...named,topics:["Cells"],exam_board:"ocr",educational_tier:"level3_as_level"};
  expect(generationDefaults([subject],"Environmental Studies",preferences,row)).toMatchObject({board:"ocr",level:"level3_as_level"});
  const profile=await resolveServer(client(row),{...args,profileId:"one"});
  expect(profile).toMatchObject({examBoard:"ocr",educationalTier:"level3_as_level"});
  const saved=toStoredGenerationContext(await resolveServer(client(),args));
  expect(saved).toMatchObject({exam_board:"aqa",educational_tier:"level3_a_level",output_language:"fr"});
  expect(profileLanguageInstructions(undefined,saved.output_language)).toContain("French (fr)");
  const send=vi.fn(async (_url:unknown,_init?:RequestInit)=>new Response());
  await profileMarkingFetch(send,null,saved.output_language)("https://example.invalid",{
    body:JSON.stringify({messages:[{role:"system",content:"Use the rubric."}]}),
  });
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][1]?.body).toContain("French (fr)");
});
