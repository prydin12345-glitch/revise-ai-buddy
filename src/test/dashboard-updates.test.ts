import {it,expect,vi} from 'vitest';
import {homeOrder,saveOrder} from '@/hooks/useHomeOrder';
import {classColour,hasColourClash,nextWheelPoint,wheelHex} from '@/lib/setup-colours';
import {classSubjectLabels} from '@/lib/class-subjects';
import {studySessionsFromRows} from '@/lib/dashboard-stats-data';

const save=vi.hoisted(()=>vi.fn(async (_value:unknown)=>({error:null})));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({upsert:save})}}));
it('prefers account order and preserves the latest drag order through rapid changes',async()=>{
 const first={sort:'az' as const,keys:['b','a']}, last={sort:'mine' as const,keys:['a','b']};
 localStorage.setItem('examly:home-subject-order:alice',JSON.stringify(first));
 expect(homeOrder('alice',null)).toEqual(first);
 expect(homeOrder('bob',null).keys).toEqual([]);
 expect(homeOrder('alice',last)).toEqual(last);
 await Promise.all([saveOrder('alice',first),saveOrder('alice',last)]);
 expect(save.mock.calls.map(([v])=>v)).toEqual([first,last].map(home_subject_order=>({user_id:'alice',home_subject_order})));
});
it('keeps personal colours and names for assigned work and finds distinct colours beyond twelve',()=>{
 const colours:string[]=[];
 for(let i=0;i<19;i++) colours.push(classColour(colours,'#5577de'));
 expect(hasColourClash(colours)).toBe(false);
 expect(classColour([],undefined)).toBe(wheelHex(nextWheelPoint([])));
 expect(classSubjectLabels([{name:'Music',color:'#ffff00'}],[{id:'id',subject_name:'Composition',previous_names:['Music'],subject_color:'#112233'}])).toEqual([{name:'Composition',color:'#112233'}]);
});
it('keeps older revision sessions scoped to their linked exam or quiz',()=>{
 const date='2026-12-12';
 const link={subject_id:'History',profile_id:'profile'};
 const sessions=studySessionsFromRows([],[],[
   {id:'1',date,duration:30,subject:'History',exams:link},
   {id:'2',date,duration:30,subject:'History',practice_question_sets:link},
   {id:'3',date,duration:30,subject:'History'},
 ]);
 expect(sessions.map(row=>[row.subject,row.profileId])).toEqual([['History','profile'],['History','profile'],['History',null]]);
});
