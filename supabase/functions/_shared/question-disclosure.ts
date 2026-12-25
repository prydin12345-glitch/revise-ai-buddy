import { assembledModelText, coerceMcqOptions, flattenAnswerKey, isMcqType, canonicalMcqAnswer } from "./model-question-normalization.ts";
import { embeddedTables } from "./question-resources.ts";
import { proseOnly } from "./programming-content.ts";
import type { CandidatePart, QuestionDefect } from "./question-contract-validator.ts";

/**
 * Compare short private results against *public statements*, never against
 * another mark scheme. Repeated inputs, common numbers and MCQ distractors
 * are not by themselves evidence. Do not edit the data or guess a new key.
 */
const normalize = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/\\(?:d?frac|tfrac)\{(\d+)\}\{(\d+)\}/g, "$1/$2")
  .replace(/\\approx\b/g, "≈")
  .replace(/\\(?:left|right|mathrm|text|operatorname)\b/g, "").replace(/\\[%]/g, "%")
  .replace(/\\[()[\],;! ]|[\x24{}]/g, "").replace(/[−–]/g, "-")
  .replace(/(\d),(?=\d)/g, "$1.").replace(/\s+/g, " ").trim();

const proof = /\b(?:(?:show|establish|verify|prove|demonstrate|confirm|montr(?:er|ez)|demontre[rz]|verifie[rz]|prouve[rz]|justifie[rz]|demuestr[ae]|demostrar|verifi(?:ca|que)|comprueb[ae]) (?:that|que|qu['’]))/;
const followThrough = /\b(?:follow[- ]through|if you (?:have |were |are )?(?:did not|didn['’]t|do not|have not|not|cannot|can['’]t|could not|couldn['’]t|unable|failed)|if (?:no|your) (?:answer|result) (?:was|is) (?:found|unavailable|missing|incorrect)|for the (?:rest|remainder) of (?:this|the) (?:question|exercise)[, ]+(?:take|use|assume)|si vous (?:n['’]|ne )|a defaut de resultat|pour la suite(?: de [^,.]{1,40})?[, ]*(?:on (?:prendra|admettra)|prendre|utiliser)|si no (?:ha|has|puede|puedes|obtuvo|obtuviste)|para el resto (?:del ejercicio|de la pregunta) (?:use|utilice))\b/;
const readingTask = /\b(?:read(?: off)?|look up|retrieve|lire|relever|leer|identificar)\b.*\b(?:table|tableau|tabla|chart|graph\w*|diagram|grafico|figure|figura|extract|passage)\b/;
const reference = /\b(?:answer|result|value|solution|reponse|resultat|valeur|respuesta|resultado|valor)\b/;
const assigned = /(?:[=:≈]|\b(?:is|was|equals|of|as|est|vaut|de|egale? a|es|vale|son|take|use|using|utiliser|utilisant))\s*$/;
const quantities = /(?<![\p{L}\d.])[-+]?(?:\d+\s*\/\s*\d+|\d*\.\d+|\d+)(?:\s*%)?(?![\d]|\.\d)/gu;
const variables = /\b[a-z]\s*\([^()]{1,32}\)/g;
const terms = (s: string) => s.match(/\p{L}{4,}/gu)?.filter(w =>
  !/^(?:find|calculate|calculer|calcular|determin\w*|give|using|with|from|which|what|that|this|your|question|number|part|given|following|pour|dans|avec|soit|donne\w*|suivant\w*|quelle?|valeur|value|partie|result\w*|answer|obtenir|sachant|event|evenement|cada|para|valor)$/.test(w)) ?? [];

function number(s: string) {
  const [a,b] = s.replace(/[\s%]/g, "").split("/");
  const value = Number(a) / (b === undefined ? 1 : Number(b)) / (s.endsWith("%") ? 100 : 1);
  return Number.isFinite(value) ? String(Number(value.toPrecision(14))) : "";
}

type Result = { value: string; numeric: boolean; task: string; symbols: string[] };
function resultOf(row: CandidatePart): Result | undefined {
  const task = normalize(proseOnly(assembledModelText(row)));
  if (!task || proof.test(task) || Number(row.marks) <= 0) return;
  let key = flattenAnswerKey(row.correct_answer);
  if (isMcqType(row.question_type)) {
    const choices = coerceMcqOptions(row);
    if (!choices) return;
    const label = canonicalMcqAnswer(key, choices);
    key = /^[A-Z]$/.test(label) ? choices[label.charCodeAt(0)-65] : label;
  }
  // Prefer a labelled final answer. Otherwise use only the result clause,
  // never operands, subsequent rubric weights, mark bands or arbitrary figures.
  const lines = String(key ?? "").split(/\n|; /).map(normalize).filter(Boolean);
  const primary = lines.find(s => /^(?:final answer|answer|result|reponse|resultat|respuesta|resultado)\s*[:=]/.test(s)) ?? lines[0];
  if (!primary || primary.length > 500) return;
  const clause = primary.split(/\.\s+(?=\p{L})/u)[0].replace(/\s*[(\[]?\d+\s*(?:points?|marks?|pts?|puntos?)\b.*$/, "")
    .replace(/^(?:final answer|answer|result|reponse|resultat|respuesta|resultado)\s*[:=]\s*/, "").replace(/[.;]$/, "");
  const values = [...clause.matchAll(quantities)];
  const last = values.at(-1);
  if (last) {
    const before = clause.slice(0, last.index).trim();
    const after = clause.slice(last.index! + last[0].length).trim();
    if (before && !assigned.test(before) && !/\b(?:donc|thus|hence|so|obtenemos|environ|approximately)$/.test(before)) return;
    if (after && !/^(?:[a-zμΩ°]{1,6}(?:[²³]|\^?-?\d)?(?:\/[a-z]{1,5})?|\([ma]\d\))$/i.test(after)) return;
    const value = number(last[0]);
    if (!value || [...task.matchAll(quantities)].some(m => number(m[0]) === value)) return;
    const symbols = (before.match(variables) ?? task.match(variables) ?? []).map(s => s.replace(/\s/g,""));
    const requested = task.match(/\b(?:find|calculate|determine|calculer|determiner|calcular|hallar) (?:the value of |la valeur de |el valor de )?([a-z])\b(?!\s*\()/);
    if (requested) symbols.push(requested[1]);
    return { task, value, numeric:true, symbols };
  }
  if (!/^[\p{L}][\p{L} ’'-]{2,63}$/u.test(clause) || clause.split(" ").length > 6 ||
      /^(?:true|false|vrai|faux|yes|no|verdadero|falso)$/.test(clause) || task.includes(clause)) return;
  return { task, value:clause, numeric:false, symbols:[] };
}

// Keep column/series names beside values. Never scan arbitrary JSON, hidden
// solutions, layout coordinates, point IDs, or marking metadata as public text.
type PublicStatement = { text: string; measurement?: boolean };
function resourceText(source: unknown, out: PublicStatement[], level = 0) {
  if (level > 9 || source == null) return;
  if (typeof source === "string") {
    if (!level && /^\s*[[{]/.test(source)) {
      try { resourceText(JSON.parse(source), out, level+1); return; } catch { /* plain text */ }
    }
    out.push({ text: source });
    if (level < 5 && /<table|\|/i.test(source)) {
      for (const {table} of embeddedTables(source)) resourceText(table, out, level+1);
    }
  } else if (Array.isArray(source)) {
    for (const item of source) resourceText(item, out, level+1);
  } else if (typeof source === "object") {
    const item = source as Record<string, unknown>;
    const headers = item.headers ?? item.columns;
    if (Array.isArray(headers) && Array.isArray(item.rows)) {
      for (const row of item.rows) if (Array.isArray(row)) {
        row.forEach((value,i) => out.push({ text: `${headers[i] ?? ""} = ${value}`, measurement: true }));
        if (row.length === 2) out.push({ text: `${row[0]} = ${row[1]}`, measurement: true });
      }
    }
    if (typeof item.label === "string") {
      const values = Array.isArray(item.data) ? item.data : [item.value];
      for (const val of values) {
        const n = val?.y ?? val;
        if (typeof n === "number" || typeof n === "string") out.push({ text: `${item.label} = ${n}`, measurement: true });
      }
    }
    for (const field of ["label","labels","text","title","caption","description","annotations","elements","nodes","edges","points",
      "paragraphs","content_text","content_html","content_json","content","passage","lines","headers","columns","unitsNote","datasets","series","graphConfig",
      "data","options","resources","figures","table","chart_data","diagram_config","axisLabels","xLabel","yLabel"]) {
      if (field in item) resourceText(item[field], out, level+1);
    }
  }
}

function namesPart(prefix: string, n: string, sibling: boolean) {
  const id = n.toLowerCase().replace(/^q|[^a-z0-9]/g, "");
  const refs = prefix.matchAll(/\b(?:q(?:uestion)?|part(?:ie)?|parte|apartado|exercice|ejercicio|(?:answer|result|reponse|resultat|respuesta|resultado)(?: to| in| a| de)?)\s*[:#]?\s*(\d+\s*(?:\([a-z]+\)|[a-z]\b)?|\([a-z]+\)|[a-z]\b)/g);
  return [...refs].some(m => {
    const ref = m[1].replace(/[^a-z0-9]/g, "");
    const tail = prefix.slice(m.index! + m[0].length).trim();
    if (!/^(?:[=:≈,(]|is|was|equals|est|vaut|es|vale|of|de|as|,? (?:which is|soit))$/.test(tail)) return false;
    return ref === id || (sibling && ref === id.replace(/^\d+/, ""));
  });
}

function reveals(result: Result, surface: PublicStatement, n: string, sibling: boolean) {
  const visible = surface.text;
  const { task, numeric, value, symbols } = result;
  const hits = numeric ? [...visible.matchAll(quantities)].filter(m => number(m[0]) === value)
    : [...visible.matchAll(new RegExp(`(?<![\\p{L}])${value}(?![\\p{L}])`, "gu"))];
  for (const hit of hits) {
    const prefix = visible.slice(Math.max(0, hit.index!-180), hit.index).split(/(?<=[.!?])\s+/).at(-1)!.trim();
    if (!prefix || followThrough.test(prefix)) continue;
    const named = namesPart(prefix, n, sibling);
    if (named && (reference.test(prefix) || assigned.test(prefix))) return true;
    if (!assigned.test(prefix) || readingTask.test(task)) continue;
    // A table cell or plotted point can be exactly what the student must
    // read. Only infer disclosure from raw data for a computed target.
    if (surface.measurement && !/\b(?:calcul\w*|compute|determin\w*|derive|work out|find|deduir\w*|hallar|deducir)\b/.test(task)) continue;
    const label = prefix.replace(assigned, "").split(/[,;]\s+/).at(-1)!.trim();
    // In "estimate the cost of 7 items" the number counts the items,
    // even when the preceding instruction also references a result of 7.
    if (/\b(?:of|de)$/.test(prefix) && /\b(?:estimate|calculate|find|calculer|estimer|calcular|estimar)\b/.test(label)
        && !/\b(?:is|est|es) (?:of|de)$/.test(prefix)) continue;
    const scalar = label.match(/\b[a-z]$/)?.[0];
    if (sibling && numeric && scalar && /[=:≈]$/.test(prefix)) {
      if (symbols.includes(scalar) || (scalar === "p" && /\bprobabili\w*\b|\bp\(/.test(task))) return true;
      if (symbols.length) continue;
    }
    const symbol = label.match(/\b[a-z]\s*\([^()]{1,32}\)$/)?.[0].replace(/\s/g,"");
    if (symbol && symbols.length) {
      if (symbols.includes(symbol)) return true;
      continue;
    }
    // A raw reading may equal the change or mean by coincidence. Require
    // the *derived* quantity to be identified in a purported disclosure.
    const derived = task.match(/\b(?:rise|fall|change|difference|mean|average|median|increase|decrease|range|variation|ecart|moyenne|diferencia|aumento|promedio)\b/);
    if (derived && !label.includes(derived[0])) continue;
    const common = new Set(terms(label).filter(word => terms(task).includes(word)));
    // Require a shared target, not merely an equal input in a different
    // calculation. A recurring integer/short word needs stronger evidence.
    if (common.size && (sibling || !numeric || common.size > 1 || !Number.isInteger(Number(value)))) return true;
    if (sibling && numeric && !Number.isInteger(Number(value)) &&
        (symbol?.startsWith("p(") || /\bprobabili\w*\b/.test(label)) && /\bprobabili\w*\b|\bp\(/.test(task)) return true;
  }
  return false;
}

type Surface = PublicStatement & { index: number; location: string };
const group = (row: CandidatePart) => String(row.root_question_number ?? row.parent_question_number ??
  String(row.question_number ?? "").match(/^Q?(\d+)/i)?.[1] ?? "");

export function answerDisclosureDefects(rows: CandidatePart[], shared?: unknown): QuestionDefect[] {
  const surfaces: Surface[] = [];
  const add = (index: number, location: string, values: unknown[]) => {
    const strings: PublicStatement[] = [];
    for (const value of values) resourceText(value, strings);
    for (const statement of strings) {
      const text = normalize(proseOnly(statement.text));
      if (text) surfaces.push({...statement, index, text, location});
    }
  };
  rows.forEach((r, i) => {
    add(i, "question", [assembledModelText(r), r.question_latex, r.options, r.responsePublicText]);
    add(i, "resource", [r.diagram_config, r.diagramConfig, r.chart_data, r.table_data]);
  });
  add(-1, "shared resource", [shared]);
  const defects: QuestionDefect[] = [];
  rows.forEach((row,i) => {
    const result = resultOf(row);
    if (!result) return;
    const n = String(row.question_number ?? i+1);
    for (const surface of surfaces) {
      const j = surface.index;
      if (j === i && surface.location === "question") continue;
      if (!reveals(result, surface, n, j >= 0 && !!group(row) && group(row) === group(rows[j]))) continue;
      // Rewrite the offending group. A frozen insert cannot be rewritten, so
      // choose a task which is not already solved by the supplied material.
      const target = j < 0 ? i : j;
      const part = rows[target];
      const partId = String(part.id ?? part.question_number ?? "part_" + (target+1));
      if (!defects.some(d => d.partId === partId)) defects.push({
        code:"answer_disclosure", partId, parentId:part.parent_question_number ?? part.root_question_number ?? null,
        detail:`The ${surface.location} discloses the result requested in ${n}. ${j < 0
          ? "Keep the shared material fixed and assess a new inference from it."
          : "Keep required inputs. Refer to the earlier result by part number or redesign the dependency and check all affected keys."}`,
      });
    }
  });
  return defects;
}
