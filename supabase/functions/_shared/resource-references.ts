import { graphIntegrityIssues } from "./graph-integrity.ts";
import { proseOnly } from "./programming-content.ts";
import { referencesExternalInsert } from "./question-text-scrubber.ts";
import { embeddedTables, type resolveQuestionResources } from "./question-resources.ts";
import { isBiologyDiagram } from "./biology-assessment-resources.ts";
import { isPhysicsDiagramType } from "./physics-diagram-contract.ts";
import type { CandidatePart } from "./question-contract-validator.ts";

type Kind = "figure" | "diagram" | "graph" | "table" | "map" | "text" | "image" | "insert" | "booklet";
type Reference = { kind: Kind; id?: string; name: string; chartType?: string };
type Asset = { kind: Kind; id?: string; chartType?: string; insert?: Record<string, any> };
type Issue = {code: "missing_required_resource" | "invalid_resource"; detail: string};

// Explicit pointers only. Talking about a circuit, an energy source, a text
// studied in class or the graph of a function is not evidence of a picture.
const nouns: Record<Exclude<Kind, "insert" | "booklet">, string> = {
  figure: "figures?|fig\\.?|figuras?",
  table: "tables?|tableaux?|tablas?",
  graph: "(?:cumulative frequency|scatter|line|bar|pie|climate) (?:diagrams?|charts?|graphs?|curves?)|graphs?|charts?|histograms?|frequency polygon|graphiques?|courbes?|gr[aá]fic[ao]s?",
  diagram: "diagrams?|sketch|circuit|network|sch[eé]mas?|diagramas?|esquemas?",
  map: "maps?|cartes?|mapas?",
  image: "images?|photos?|photographs?|fotograf[ií]as?|im[aá]genes?|imagen",
  text: "booklet investigations?|passages?|extracts?|sources?|texts?|poems?|interpretations?|extraits?|textes?|textos?|extractos?|pasajes?|fuentes?",
};
const chartNames: Record<string, string> = {
  "bar": "bar_chart", "line": "line_chart", "pie": "pie_chart", "climate": "climate_chart",
  "frequency polygon": "frequency_polygon", "cumulative frequency": "cumulative_frequency", "histogram": "histogram",
};
const noun = new RegExp("(?<![\\p{L}\\p{N}_])(?:" +
  Object.entries(nouns).map(([kind, pattern]) => "(?<" + kind + ">" + pattern + ")").join("|") +
  ")(?![\\p{L}_])", "giu");
const idPattern = /^\s*(?:[nN]°\s*)?(\d+(?:\.\d+)?[a-zA-Z]?|[A-Z])(?![\p{L}\d])/u;
const determiner = /(?:\b(?:the|this|given|provided|following|supplied|accompanying|le|la|cet|cette|du|au|el|esta|este|del|siguiente)\s+|\bl['’])$/i;
const pointer = /(?:\b(?:use|using|study|read|consult|refer(?:ring)? to|on|from|in|of|with|by|see|complete|label|annotate|interpret|analyse|analyze|according to|observe|examine|utilise[rz]?|observe[rz]?|compl[eé]te[rz]?|dans|sur|selon|partir de|aide de|apr[eè]s|usa|utiliza|observa|seg[uú]n|en|de|completa|lee)\s+(?:(?:the|this|given|provided|following|supplied|accompanying|le|la|el|esta|este|siguiente)\s+|l['’])?|\b(?:du|del|au)\s+)$/i;
const location = /^\s+(?:(?:is |are )?(?:below|above|provided|given|shown|supplied|presented|illustrated|depicted|plotted|opposite|alongside|attached)|ci[- ](?:dessus|dessous|contre|joint)|suivant[e]?|fourni[e]?|anterior|siguiente|adjunt[ao]|de arriba|de abajo)\b/i;
const describes = /^\s+(?:shows?|depicts?|illustrates?|represents?|gives?|provides?|displays?|presents?|montre|donne|repr[eé]sente|illustre|indique|presenta|muestra|representa|ilustra)\b/i;
const create = /\b(?:draw|drawing|construct|constructing|sketch|sketching|plot|plotting|produce|make|create|design|trace[rz]?|dessine[rz]?|construire|construisez|dibuja[r]?|traza[r]?|construye|representa)\s+(?:(?:a|an|the|your|own|suitable|appropriate|labelled|labeled|scale|un|une|le|la|el|una|new|fully|rough|venn|tree|circuit|ray|free.body|frequency|chance|probability|vertical|horizontal)\s+){0,4}$/i;
const own = /^\s+(?:(?:that |which )?you (?:have )?(?:drew|plotted|constructed|produced|sketched)|que vous avez|que has|de tu autor[ií]a)\b/i;

function references(raw: string): Reference[] {
  const text = proseOnly(raw).normalize("NFC").replace(/\*\*/g, "").replace(/\s+/g, " ");
  const result: Reference[] = [];
  const constructed = new Set<Kind>();
  for (const match of text.matchAll(noun)) {
    const before = text.slice(Math.max(0, match.index! - 110), match.index);
    const after = text.slice(match.index! + match[0].length);
    const kind = Object.keys(match.groups!).find(k => match.groups![k]) as Kind;
    if (/\bsignificant $/i.test(before) || /\b(?:your|votre|tu) $/i.test(before) || own.test(after)) continue;
    if (create.test(before)) {
      constructed.add(kind);
      continue;
    }
    const descriptor = match[0].toLowerCase().replace(/s$/, "").replace(/ (?:chart|graph|curve|diagram)$/, "");
    const chartType = chartNames[descriptor];
    const id = idPattern.exec(after);
    if (id) {
      const type = /\bbooklet $/i.test(before) || /^booklet /i.test(match[0]) ? "booklet" : kind;
      result.push({ kind: type, chartType, id: id[1].toUpperCase(), name: match[0] + " " + id[1] });
      // A single label must never satisfy an entire list (Figures 1 and 2).
      if (/s$/i.test(match[0])) {
        let rest = after.slice(id[0].length);
        while (true) {
          const next = /^\s*(?:,\s*(?:(?:and|et|y)\s+)?|(?:and|et|y)\s+)(\d+(?:\.\d+)?[a-zA-Z]?|[A-Z])\b/.exec(rest);
          if (!next) break;
          result.push({ kind: type, chartType, id: next[1].toUpperCase(), name: match[0] + " " + next[1] });
          rest = rest.slice(next[0].length);
        }
      }
      continue;
    }
    if (constructed.has(kind) && !location.test(after)) continue;
    // A mathematical object may be specified analytically without an illustration.
    if (kind === "graph" && /^ of\b/i.test(after) && /\b(?:of|to|on|under|above|below) the $/i.test(before)) continue;
    const implicit = determiner.test(before) && describes.test(after);
    const supplied = /^ (?:of |de )?[^!?;\n]{1,96}? (?:is|are) (?:shown|drawn|plotted|given|provided)\b/i.test(after) &&
      /(?:^|\. )(?:The|A|An) $/i.test(before);
    const explicit = pointer.test(before) && determiner.test(before);
    const visualOnly = /^(?:circuit|network|source|text|texte|texto|interpretation|image)$/i.test(match[0]);
    if (location.test(after) || implicit || supplied || /\b(?:following|siguiente|accompanying|supplied|provided) $/i.test(before) ||
        (explicit && (!visualOnly || /\b(?:shown|represented|provided|read|use|using|study) (?:in |by )?the $/i.test(before)))) {
      result.push({ kind, chartType, name: match[0] });
    }
  }
  if (referencesExternalInsert(text) && /\b(?:insert|separate sheet|resource (?:sheet|booklet)|(?:source|stimulus) (?:sheet|material))\b/i.test(text))
    result.push({kind:"insert",name:"insert"});
  return result;
}

export const referencesResource = (text: string) => references(text).length > 0;

const labelId = (label: unknown) => typeof label === "string" ? references(label).find(r => r.id)?.id : undefined;
const nonempty = (value: unknown) => typeof value === "string" && !!value.trim();
const imageUrl = (value: unknown) => typeof value === "string" && /^(?:https?:\/\/\S+|\/[^/].+|data:image\/[^;]+;base64,\S+|[\w./-]+\.(?:png|jpe?g|gif|webp|svg)(?:\?\S+)?)$/i.test(value);
const lines = (value: unknown) => Array.isArray(value) && value.some(nonempty);
const collection = (value: unknown) => Array.isArray(value) && value.length > 0;

function record(raw: unknown): Record<string, any> | undefined {
  if (typeof raw === "string" && raw.trimStart().startsWith("{")) {
    try { raw = JSON.parse(raw); } catch { return; }
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, any>;
}

// Mirror the player's two wrapper locations. A solution curve or expected
// points never stand in for the data visible in a graph-reading question.
function readingGraph(part: CandidatePart) {
  const key = typeof part.correct_answer === "string" && !part.correct_answer.includes("graphType") ? undefined : record(part.correct_answer);
  const wrapper = key?.graphType ? key : record(part.diagram_config ?? part.diagramConfig);
  if (part.question_type !== "graph_interpretation" && wrapper?.graphType !== "interpretation") return;
  const series = wrapper?.graphConfig?.series;
  const valid = Array.isArray(series) && series.length > 0 && series.every(s =>
    Array.isArray(s?.data) && s.data.length && s.data.every((p: any) => Number.isFinite(p?.x) && Number.isFinite(p?.y)));
  return { valid, wrapper };
}

function localAssets(part: CandidatePart, resources: ReturnType<typeof resolveQuestionResources>, reading: ReturnType<typeof readingGraph>): Asset[] {
  const out: Asset[] = [];
  const add = (kind: Kind, value: any) => out.push({ kind, chartType: value.type, id: value.figureNumber != null
    ? String(value.figureNumber).toUpperCase() : labelId(value.caption ?? value.displayLabel ?? value.title) });
  if (resources.table) add("table", resources.table);
  if (resources.passage) add("text", resources.passage);
  // An explicitly quoted extract in the displayed stem is available without a booklet.
  const quoted = /\b(?:source|extract|passage|text|texte|extrait|texto|extracto)\s*(?:[A-Z]|\d+)?\s*:\s*[“"«][^”"»]{10,}[”"»]/gi;
  for (const match of proseOnly(resources.text).matchAll(quoted)) {
    add("text", {caption: match[0].split(":")[0]});
  }
  if (part.question_type === "table_grid") {
    const grid = record(part.responseGrid);
    if (collection(grid?.rows) && collection(grid?.headers)) add("table", grid);
  }
  for (const entry of embeddedTables(resources.text)) add("table", entry.table);
  if (Array.isArray(part.figure_urls)) part.figure_urls.forEach((url, i) => {
    if (imageUrl(url)) out.push({ kind: "image", id: String(i + 1) });
  });
  // A solution-only chart, physics_no_figure sentinel, empty object or mere
  // has_figures flag supplies nothing to the student.
  const config = record(part.diagram_config ?? part.diagramConfig ?? part.chart_data);
  if (config) {
    if (isPhysicsDiagramType(config.type) || isBiologyDiagram(config) || config.kind === "biology_visual" ||
        (config.type === "multi_option" && collection(config.diagrams)) ||
        /^(?:probability_tree|venn_two|venn_three|two_way_table|sample_space|punnett_maths)$/.test(config.type))
      add("diagram", config);
    if (config.transformationConfig?.originalFunction || config.graphType === "transformation" && config.originalFunction)
      add("graph", config);
  }
  if (reading?.valid) add("graph", reading.wrapper);
  if (part.question_type === "graph_plotting" &&
      /\b(?:plot|mark|draw|place)\s+(?:the |these |a )?(?:points?|coordinates?|line)\b[^.?!]*\bon (?:the |this |a )?(?:blank )?(?:graph|grid|axes)\b/i.test(resources.text) &&
      !/\b(?:read|shows?|intersect\w*|estimate|given curve|using the graph)\b/i.test(resources.text)) {
    const grid = config?.graphConfig ?? record(part.correct_answer)?.graphConfig;
    if (grid) add("graph", grid);
  }
  const chart = resources.chart;
  if (chart && chart.type !== "data_table") {
    const rendered = chart.type === "bar_chart" ? collection(chart.bars) || collection(chart.grouped)
      : chart.type === "pie_chart" ? collection(chart.segments)
      : chart.type === "histogram" ? collection(chart.bins)
      : chart.type === "boxplot" ? typeof chart.data?.q1 === "number"
      : chart.type === "climate_chart" ? chart.months?.length === 12 && typeof chart.location === "string"
      : collection(chart.datasets) || collection(chart.points) || collection(chart.classes);
    if (rendered) add("graph", chart);
  }
  return out;
}

function sharedAssets(input: unknown, partId?: string): Asset[] {
  const out: Asset[] = [];
  for (const item of (Array.isArray(input) ? input.flat() : [input])) {
    if (!item || typeof item !== "object") continue;
    if (item.stimulusVersion === 1 && partId && (!Array.isArray(item.stimulusPartIds) || !item.stimulusPartIds.includes(partId))) continue;
    const add = (kind: Kind, id?: string) => out.push({kind, id, insert:item});
    if (item.source_label) {
      const id = labelId(item.source_label);
      if (imageUrl(item.content_url)) add("image", id);
      if (nonempty(item.content_text)) add(item.resource_type === "data_table" ? "table" : "text", id);
      continue;
    }
    const id = item.displayLabel ? labelId(item.displayLabel) : item.figureNumber != null ? String(item.figureNumber).toUpperCase() : undefined;
    if (item.type === "data_table" && collection(item.columns) && collection(item.rows) &&
        item.rows.every((r: unknown) => Array.isArray(r) && r.length === item.columns.length)) add("table", id);
    if (item.type === "map_points" && collection(item.points)) add("map", id);
    if (["passage","source","text_extract"].includes(item.type) && (lines(item.paragraphs) || lines(item.lines))) add("text", id);
    const texts = item.interpretations ?? item.texts ?? item.poems;
    if (Array.isArray(texts)) {
      if (texts.some(t => nonempty(t?.text) || lines(t?.lines))) add("text", id);
      for (const entry of texts) {
        if (entry?.label && (nonempty(entry.text) || lines(entry.lines))) add("text", String(entry.label).toUpperCase());
      }
    }
  }
  return out;
}

// Keep legacy maps categorical and reject entity comparisons that cannot be
// read from a named insert. Report the defect for repair rather than dropping
// the entire question and changing the paper's marks.
function insertIssue(text: string, asset: Asset): string | undefined {
  const item = asset.insert;
  if (item?.type === "map_points" && /\bcalculat|difference between|to the nearest|percentage|per\s?cent\b|\bmean\b|\bmedian\b|\bsum of\b|how many (more|fewer|times)|times (greater|higher|larger)/i.test(text))
    return "The categorical map does not supply the raw values needed for this calculation.";
  if (item?.type !== "data_table" || !Array.isArray(item.rows) || item.stimulusVersion === 1) return;
  const words = new Set([...(item.columns ?? []),...item.rows.flat()].filter(nonempty).join(" ").toLowerCase().split(/[^a-z]+/));
  for (const pair of text.matchAll(/(?:for|between)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s+and\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/g)) {
    if ([pair[1], pair[2]].some(name => name.toLowerCase().split(" ").some(word => !words.has(word))))
      return "The named comparison does not match the places or entities in the referenced table.";
  }
}

export function referenceIssues(part: CandidatePart, resources: ReturnType<typeof resolveQuestionResources>,
  available: ReadonlySet<string>, sharedResources: unknown, partId?: string): Issue[] {
  const text = [resources.text, part.responsePublicText].filter(Boolean).join("\n");
  const refs = references(text);
  const reading = readingGraph(part);
  if (reading?.valid === false) return [{code: "missing_required_resource",
    detail: "Supply a visible interpretation graph with finite series data. A blank drawing grid or private solution is not a reading graph."}];
  const issues: Issue[] = [];
  if (reading?.valid) {
    if (!collection(reading.wrapper?.interpretationFields))
      issues.push({code: 'invalid_resource', detail: 'An interpretation graph needs an answer field for the reading.'});
    const config = reading.wrapper!.graphConfig;
    const chart = {...config, type: config.chartType === "line" ? "line_chart" : "scatter_plot",
      domainX: config.domainX ?? config.xDomain, domainY: config.domainY ?? config.yDomain,
      datasets: config.series };
    // Interpretation controls accept answers but cannot draw on the graph.
    for (const detail of graphIntegrityIssues(text, chart)) issues.push({code: "invalid_resource", detail});
  }
  if (!refs.length && !part.requires_resource) return issues;
  const local = localAssets(part, resources, reading);
  const shared = sharedAssets(sharedResources, partId);
  const ids = new Set(refs.filter(r => r.kind !== "booklet").map(r => r.id).filter(Boolean));
  const labels = [...available].flatMap(references);
  const missing = new Set<string>();
  const matches = (asset: Asset, ref: Reference) =>
    (ref.kind === asset.kind && (!ref.chartType || asset.chartType === ref.chartType)) ||
    (ref.kind === "figure" && (asset.kind !== "text" || !!asset.insert?.figureNumber)) ||
    (asset.kind === "image" && ["graph","diagram","map"].includes(ref.kind));
  if (!refs.length && !local.length && !shared.some(asset => asset.insert?.source_label && text.includes(asset.insert.source_label)) && ![...available].some(label => label && text.includes(label))) missing.add("required resource");
  for (const ref of refs) {
    if (labels.some(label => label.kind === ref.kind && label.id === ref.id)) continue;
    if (ref.kind === "booklet" && sharedResources === undefined) continue; // isolated part, checked by guidedStimulusIssues
    const insert = shared.find(asset => {
      if (ref.kind === "insert") return true;
      if (ref.kind === "booklet") return asset.insert?.stimulusVersion === 1 && asset.id === ref.id;
      return matches(asset, ref) && (ref.id ? asset.id === ref.id : !asset.insert?.stimulusVersion || refs.some(r => r.id === asset.id));
    });
    if (insert) {
      const detail = insertIssue(proseOnly(text), insert);
      if (detail) issues.push({code: "invalid_resource", detail});
      continue;
    }
    if (local.some(asset => matches(asset, ref) && (!ref.id || (asset.id ? asset.id === ref.id : ids.size === 1)))) continue;
    missing.add(ref.name);
  }
  if (missing.size) issues.push({code:"missing_required_resource",detail:
    "No matching visible resource for " + [...missing].join(", ") + ". Cite the correct existing material. Keep required resources and givens. Remove an incorrect reference only when the entire task is independently answerable. Another part's resource is not automatically displayed."});
  return issues;
}
