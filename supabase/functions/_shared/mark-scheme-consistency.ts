import { conflictingFinal } from './maths-key-integrity.ts';
import { proseOnly } from './programming-content.ts';

/** Compare like-for-like named quantities and bounded closed expressions.
 * Ambiguous prose, alternative routes and unsupported arithmetic are ignored. */
export interface MarkSchemeConsistencyIssue {
  code: 'contradictory_mark_scheme';
  detail: string;
  exact?: boolean;
}
const numberPattern = '[-+]?\\d+(?:\\.\\d+)?(?:\\s*(?:×|\\*|\\\\times)\\s*10\\s*(?:\\^?\\s*\\{?\\s*[-+]?\\d+\\s*\\}?)|[eE][-+]?\\d+)?';
const unitPattern = '(?:kg|mol|Hz|Pa|Wb|Bq|Gy|Sv|eV|[gmsAKNJWTVCFΩ])(?:\\s*(?:\\^?\\s*[-+]?\\d+))?';
const superscripts:Record<string,string>={'⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁻':'-','⁺':'+'};
function literalText(raw: string): string {
  return proseOnly(raw).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g,run=>'^'+[...run].map(char=>superscripts[char]).join(''))
    .replace(/\\(?:mathrm|text|mathit)\s*\{([^{}]*)\}/g,'$1')
    .replace(/\\[,;! ]/g,' ').replace(/[$]/g,'').replace(/[−–]/g,'-');
}
function numeric(literal:string):{value:number;rounding:number}|null{
  const clean=literal.replace(/[{} \t]/g,'').replace(/\\times|×/g,'*');
  const match=clean.match(/^([-+]?\d+(?:\.\d+)?)(?:(?:\*10\^?)([-+]?\d+)|[eE]([-+]?\d+))?$/);
  if(!match)return null;
  const exponent=Number(match[2]??match[3]??0), mantissa=Number(match[1]),value=mantissa*10**exponent;
  if(!Number.isFinite(value)||Math.abs(exponent)>100)return null;
  const decimals=match[1].split('.')[1]?.length??0;
  return {value,rounding:0.5*10**(exponent-decimals)};
}
type Quantity={key:string;unit:string;literal:string;value:number;rounding:number};
function quantities(text:string):Quantity[]{
  const out:Quantity[]=[];
  const assignments=new RegExp('(?:^|[;\\n])\\s*(?:final(?:\\s+answer)?\\s*[:=]\\s*)?([A-Za-z][A-Za-z0-9_{}^/ ]{0,30}?)\\s*(?:=|:)\\s*(?:±\\s*)?('+numberPattern+')[ \\t]*('+unitPattern+')?','g');
  for(const match of text.matchAll(assignments)){
    const label=match[1].trim(), parsed=numeric(match[2]);
    if(!parsed||label.split(/\s+/).length>4)continue;
    // A number at the start of an expression is not a stated result.
    const end=match.index!+match[0].length;
    const suffix=text.slice(end,end+50).split(/[;\n]/,1)[0];
    if (/^\s*(?:[+*/^−–π√×-]|\\(?:pi|sqrt|times|cdot)|\(|\.\d)/.test(suffix) || /^[a-z]/i.test(suffix) || /^[MAB]\d+$/i.test(label))continue;
    const before=text.slice(Math.max(0,match.index!-80),match.index);
    if(/\b(?:alternative|example|ECF|carried.forward|instead|if)\b/i.test(before))continue;
    out.push({key:label.includes(' ')?label.toLowerCase():label,unit:(match[3]??'').replace(/\s+/g,''),literal:match[2],...parsed});
  }
  return out;
}
function uncertainty(text:string):{literal:string;value:number;rounding:number}|null{
  const match=text.match(new RegExp('\\b(?:absolute\\s+)?uncertainty\\s*(?:(?:is|of|=|:)\\s*)?(?:±|\\\\pm)\\s*('+numberPattern+')','i'));
  if(!match)return null;
  const n=numeric(match[1]);return n?{literal:match[1],...n}:null;
}
export function markSchemeConsistencyIssues(raw:unknown):MarkSchemeConsistencyIssue[]{
  const part=raw&&typeof raw==='object'?raw as Record<string,unknown>:{correct_answer:raw};
  const answer=['correct_answer','expected_answer','answer','model_answer'].map(key=>part[key]).find(value=>typeof value==='string'&&value.trim()) as string|undefined;
  if(!answer)return [];
  const text=literalText(answer), marker=text.search(/\b(?:working(?:\s+out)?|method|mark(?:ing)?\s+scheme)\s*[:\n]/i);
  const scheme=['mark_scheme','marking_scheme','rubric','worked_solution'].map(key=>part[key]).find(value=>typeof value==='string'&&value.trim()) as string|undefined;
  const finalText=marker>=0?text.slice(0,marker):text;
  const workingText=marker>=0?text.slice(marker):scheme?literalText(scheme):'';
  const issues:MarkSchemeConsistencyIssue[]=[];
  if(conflictingFinal([answer,scheme].filter(Boolean).join('\n')))
    issues.push({code:'contradictory_mark_scheme',exact:true,detail:'The headline answer conflicts with the worked exact result. Recalculate the answer, final working and marks together.'});
  if(!workingText)return issues;
  const finals=quantities(finalText), working=quantities(workingText);
  for(const final of finals){
    const sameQuantity = (q: Quantity) => q.key === final.key && q.unit === final.unit;
    // Multiple roots or candidate values can share a label. A single
    // conclusive numerical conflict requires unambiguous endpoints.
    const matching=working.filter(sameQuantity);
    if (finals.filter(sameQuantity).length !== 1 || matching.length !== 1) continue;
    const last=matching[0];
    if(last&&Math.abs(last.value-final.value)>Math.max(final.rounding,last.rounding,Math.abs(final.value)*1e-10)){
      issues.push({code:'contradictory_mark_scheme',detail:'The private final answer for '+final.key+' conflicts with its own numerical working. Recalculate the task, final answer, units and marking guidance together.'});
    }
  }
  const initialUncertainty=uncertainty(finalText), workedUncertainty=uncertainty(workingText);
  if(initialUncertainty&&workedUncertainty&&Math.abs(initialUncertainty.value-workedUncertainty.value)>Math.max(initialUncertainty.rounding,workedUncertainty.rounding)){
    issues.push({code:'contradictory_mark_scheme',detail:'The private final uncertainty conflicts with the uncertainty in its own working. Recalculate the absolute/percentage uncertainty and accepted range together.'});
  }
  if(initialUncertainty){
    const range=workingText.match(new RegExp('\\baccept(?:ed)?\\s*(?:(?:answers?|range)\\s*(?:from|of)?\\s*)?[(:]?\\s*±?\\s*('+numberPattern+')\\s*(?:to|-)\\s*±?\\s*('+numberPattern+')','i'));
    const low=range&&numeric(range[1]),high=range&&numeric(range[2]);
    if(low&&high&&low.value<=high.value&&(initialUncertainty.value<low.value||initialUncertainty.value>high.value)){
      issues.push({code:'contradictory_mark_scheme',detail:'The private final uncertainty is outside its own explicitly accepted uncertainty range. Recalculate the final value and acceptance guidance together.'});
    }
  }
  return issues;
}
