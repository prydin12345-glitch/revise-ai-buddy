import { coerceMcqOptions, canonicalMcqAnswer, readAnswerKey, mcqComparable } from './model-question-normalization.ts';
import { markingLabels } from './profile-language.ts';

const normalise = mcqComparable;

// A binary response requires an explicit opposing pair in the same language.
// The private key still identifies the correct option in the saved order.
const booleanPairs = [
  ["true", "false"], ["vrai", "faux"], ["vraie", "fausse"], ["verdadero", "falso"],
  ["verdadera", "falsa"], ["verdadeiro", "falso"], ["vero", "falso"], ["wahr", "falsch"],
  ["richtig", "falsch"], ["waar", "onwaar"], ["prawda", "fałsz"], ["gwir", "gau"],
  ["صح", "خطأ"], ["صحيح", "خطأ"], ["真", "假"], ["对", "错"], ["正", "誤"],
];
export function isTrueFalsePair(options: string[]): boolean {
  if (options.length !== 2) return false;
  const [a,b] = options.map(option => normalise(option).toLowerCase());
  return booleanPairs.some(([yes,no]) => (a === yes && b === no) || (a === no && b === yes));
}

/** Validate the saved key before any marking calls. Never guess an answer from
 * explanations or award a mark for matching two invalid/empty strings. */
export function singleChoiceKey(question:unknown,binary=false):{options:string[];index:number;letter:string} {
  const options=coerceMcqOptions(question)??[];
  const values=options.map(normalise);
  if(binary && !isTrueFalsePair(options))
    throw new Error('A true/false question needs one true and one false option in the same language.');
  if(!binary && (options.length!==4||values.some(v=>!v||/^[a-d]$/i.test(v))||new Set(values).size!==4))
    throw new Error('Single-select question needs four distinct choices; use descriptive option text, not bare A-D labels.');
  const answer=canonicalMcqAnswer(readAnswerKey(question),options);
  const index=values.indexOf(normalise(answer));
  if(index<0)throw new Error('Single-select question has no unambiguous matching private key.');
  return {options,index,letter:String.fromCharCode(65+index)};
}

/** A selected letter or exact saved option earns one mark; multiple choices,
 * blanks and unrecognised responses earn zero. No model call is needed. */
export function markSingleChoice(question:unknown,answer:unknown,language?:string,binary=false) {
  const labels = markingLabels(language);
  const key=singleChoiceKey(question,binary);
  const text=typeof answer==='string'?answer.trim():'';
  const letter=/^[A-D]$/i.test(text)?text.toUpperCase().charCodeAt(0)-65:-1;
  const selected=letter>=0?letter:key.options.map(normalise).indexOf(normalise(text));
  const isCorrect=selected===key.index;
  return {score:isCorrect?1:0,isCorrect,
    feedback:isCorrect?`${labels.correct}!`:`${text?labels.incorrect:labels.blank}. ${labels.expected}: ${key.letter}) ${key.options[key.index]}`};
}
