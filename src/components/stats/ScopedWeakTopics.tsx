import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, CheckCircle2, Clock3, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { UnifiedTopicScore } from "@/hooks/useUnifiedTopicPerformance";

const labels={weak:"Needs attention",developing:"Developing",strong:"Strong",all:"All topics"};
type Filter=keyof typeof labels;
const attempts=(t:UnifiedTopicScore)=>t.examQuestionCount+t.practiceQuestionCount;
const pct=(v:number)=>`${v}%`;
export function ScopedWeakTopics({topics,subject,profileId,initialFilter="weak",onFilterChange,pendingCount=0}:{topics:UnifiedTopicScore[];subject:string;profileId:string;initialFilter?:Filter;onFilterChange?:(filter:Filter)=>void;pendingCount?:number}) {
  const navigate=useNavigate();
  const [filter,setFilter]=useState<Filter>(initialFilter),[search,setSearch]=useState(""),[detail,setDetail]=useState<UnifiedTopicScore|null>(null);
  const marked=useMemo(()=>topics.filter(t=>attempts(t)>0&&(t.examScore!==null||t.practiceScore!==null)),[topics]);
  const counts={weak:marked.filter(t=>t.mastery==="weak").length,developing:marked.filter(t=>t.mastery==="developing").length,strong:marked.filter(t=>t.mastery==="strong").length,all:marked.length};
  const visible=marked.filter(t=>(filter==="all"||t.mastery===filter)&&t.topic.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).sort((a,b)=>a.unifiedScore-b.unifiedScore||a.topic.localeCompare(b.topic));
  function practice(topic:string, ownerProfile?:string|null){const p=new URLSearchParams({subject,subtopic:topic,source:"weak_topics"});if(ownerProfile)p.set("profileId",ownerProfile);else if(profileId!=="all"&&profileId!=="unprofiled")p.set("profileId",profileId);navigate(`/create-practice-questions?${p}`);}
  function selectFilter(next:Filter){setFilter(next);onFilterChange?.(next);}
  if(marked.length===0)return <section className="subject-stats-panel subject-stats-topics-empty"><div className="subject-stats-empty-divider"><span/>{pendingCount?<Clock3 aria-hidden="true"/>:<BookOpen aria-hidden="true"/>}<span/></div><h2>{pendingCount?"Awaiting results":"No marked topics yet"}</h2><Button onClick={()=>practice("")}>Create a quiz</Button></section>;
  return <div className="subject-stats-weak-layout">
    <section className="subject-stats-panel subject-stats-topic-panel" aria-labelledby="weak-list-title">
      <div className="subject-stats-weak-heading"><div><h2 id="weak-list-title">Topic performance</h2></div><span>{marked.length} marked topics</span></div>
      <div className="subject-stats-search"><Search aria-hidden="true"/><Input type="search" aria-label="Search topics" placeholder="Search topics" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <div className="subject-stats-topic-filters" role="group" aria-label="Topic status">{(Object.keys(labels) as Filter[]).map(f=><button key={f} type="button" aria-pressed={filter===f} data-status={f} onClick={()=>selectFilter(f)}>{labels[f]}<span>{counts[f]}</span></button>)}</div>
      <div className="subject-stats-topic-columns" aria-hidden="true"><span>Topic</span><span>Score</span><span>Marked evidence</span><span/></div>
      <div className="subject-stats-topic-rows">{visible.map(t=><article className="subject-stats-topic-row" key={t.topicKey ?? t.topic} data-status={t.mastery}>
        <div className="subject-stats-topic-name"><span><BookOpen aria-hidden="true"/></span><div><h3>{t.topic}</h3><p>{t.scopeLabel || subject}<small>{labels[t.mastery as Exclude<Filter,"all">]||"Marked topic"}</small></p></div></div>
        <div className="subject-stats-topic-score"><strong>{pct(t.unifiedScore)}</strong><div aria-hidden="true"><span style={{width:`${t.unifiedScore}%`}}/></div></div>
        <div className="subject-stats-topic-evidence"><strong>{attempts(t)} marked questions</strong><span>{t.lastAttempted?`Last attempted ${new Date(t.lastAttempted).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}`:"No attempt date available"}</span></div>
        <div className="subject-stats-topic-actions"><Button variant="secondary" onClick={()=>practice(t.topic,t.profileId)} aria-label={`Practise ${t.topic}`}>Practise</Button><Button variant="ghost" onClick={()=>setDetail(t)} aria-label={`Details for ${t.topic}`}>Details</Button></div>
      </article>)}</div>
      {!visible.length&&<div className="subject-stats-filter-empty">{!counts.weak&&filter==="weak"&&!search?<><CheckCircle2 aria-hidden="true"/><h3>No topics need attention right now</h3><Button variant="outline" onClick={()=>selectFilter("all")}>Explore marked topics</Button></>:<><Search aria-hidden="true"/><h3>No matching topics</h3><Button variant="outline" onClick={()=>{setSearch("");selectFilter("all");}}>Clear filters</Button></>}</div>}
      <p className="subject-stats-caption">{visible.length} {visible.length===1?"topic":"topics"} shown · Scores reflect marked work, not your whole syllabus.</p>
    </section>
    <Dialog open={!!detail} onOpenChange={open=>!open&&setDetail(null)}><DialogContent className="subject-stats-topic-dialog subject-stats-expanded"><DialogHeader><DialogTitle>{detail?.topic}</DialogTitle><DialogDescription>{detail?.scopeLabel || subject} · Evidence from your marked answers</DialogDescription></DialogHeader>{detail&&<><div className="subject-stats-topic-detail-result" data-status={detail.mastery}><strong>{pct(detail.unifiedScore)}</strong><span>{labels[detail.mastery as Exclude<Filter,"all">]}</span><small>{attempts(detail)} marked questions{detail.availableMarks && ` · ${Number(detail.earnedMarks?.toFixed(2))}/${detail.availableMarks} marks`}</small></div><div className="subject-stats-evidence-split">{([["Exam",detail.examScore,detail.examQuestionCount],["Practice",detail.practiceScore,detail.practiceQuestionCount]] as const).map(([label,score,count])=><section key={label}><div><h3>{label}</h3><strong>{score===null?"Not attempted":pct(score)}</strong></div><p>{count} marked questions</p></section>)}</div>{detail.practicedSinceLastExam&&<p className="subject-stats-practised-note"><CheckCircle2 aria-hidden="true"/>Practised since your last exam</p>}<Button onClick={()=>practice(detail.topic,detail.profileId)}>Practise this topic</Button></>}</DialogContent></Dialog>
  </div>;
}
export type {Filter as StatsTopicFilter};
