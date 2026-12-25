import { isTrueFalsePair } from '../../supabase/functions/_shared/single-choice-marking';
import {isGenericPlan} from '../../supabase/functions/_shared/profile-template';
import {coerceMcqOptions,mcqComparable} from '../../supabase/functions/_shared/model-question-normalization';
import {needsCircuitTopology} from '../../supabase/functions/_shared/physics-resource-validation';
import {drawResponsePDF} from './response-pdf';
import {responseFragment, responseKeyLines, type ResponseQuestionView} from './response-view';
import {OCR_ALEVEL_BIOLOGY_ID} from '@/lib/assessment-tier';
import {readBiologyEssay,isBiologyEssayResource,formatBiologyEssayKey} from '@/lib/biology-essay';
import { gatewaySectionHeading, biologyResponseNotice, biologyPaperDisplay, ocrUnifiedPaperLabel, edexcelBiologyBPaperLabel } from "@/lib/biology-paper-display";
import { comprehensionInsertFigures, isComprehensionResource } from '@/lib/biology-comprehension';
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import ReactDOM from "react-dom/client";
import React from "react";
import { requireConsistentResources, formatHeaderUnit } from '@/lib/question-resources';
import { isBiologyDiagram, savedBiologyDiagram } from '@/lib/biology-assessment-resources';
import { resolveAssessmentPhysicsFigure, rawPhysicsFigure } from '@/lib/physics-assessment-figure';
import { isPhysicsDiagramType } from '../../supabase/functions/_shared/physics-diagram-contract';
import { readPublicGuidedStimulus } from '../../supabase/functions/_shared/guided-stimulus';
import { protectProgrammingContent, proseOnly } from './programming-content';
import { drawPDFLine, wrapPDFContent } from './pdf-programming';
import { normalisePlainNotation } from '../../supabase/functions/_shared/plain-notation';
import { drawPDFNotation, measurePDFNotation, wrapPDFNotation } from './pdf-notation';
import type { PlanChoiceSection } from '../../supabase/functions/_shared/paper-contract-types';

// ============= Type Definitions =============
interface ExamQuestion extends ResponseQuestionView {
  id: string;
  question_number: string;
  question_text: string;
  question_type: string;
  marks: number;
  options?: { label: string; text: string }[] | null;
  figure_urls?: string[] | null;
  correct_answer?: string | null;
  topic_tag?: string | null;
  sub_questions?: { label: string; text: string; marks: number }[] | null;
  requires_graph?: boolean;
  requires_diagram?: boolean;
  graph_range?: { xMin: number; xMax: number; yMin: number; yMax: number };
  table_data?: string | null;
  table_caption?: string;
  diagram_type?: string | null;
  circuit_type?: string | null;
  circuit_description?: string | null;
  graph_description?: string | null;
  diagramConfig?: any;
  diagram_config?: any;
}

interface ExamData {
  generation_context?: unknown;
  insert_figures?: unknown;
  title: string;
  subject?: string;
  exam_board?: string;
  qualification_level?: string;
  total_marks?: number;
  choiceSections?: PlanChoiceSection[];
  time_allowed?: number;
  questions: ExamQuestion[];
}

interface PDFOptions {
  includeAnswerKey?: boolean;
  includeWorkingSpace?: boolean;
  showMarks?: boolean;
  answerStyle?: 'blank' | 'lined' | 'grid' | 'minimal' | 'dotted_lines';
  includeDiagrams?: boolean;
}

interface QuestionGroup {
  mainNumber: number;
  questions: ExamQuestion[];
  totalMarks: number;
}

// ============= Math Text Segment Types =============
interface TextSegment {
  type: 'normal' | 'superscript' | 'subscript';
  text: string;
}

// ============= Constants =============
const A4_WIDTH = 210;
const A4_HEIGHT = 297;
const MARGIN = 20;
const CONTENT_WIDTH = A4_WIDTH - MARGIN * 2;
const LINE_HEIGHT = 6;
const FOOTER_HEIGHT = 20;
const HEADER_Y = 27;

const QUESTION_SPACING = 15;
const MIN_SPACE_FOR_QUESTION = 60;

const BIOLOGY_LINE_SPACING = 8;
const BIOLOGY_QUESTION_GAP = 12;
const BIOLOGY_SECTION_GAP = 18;

const GRID_CELL_SIZE = 5;
const GRID_WIDTH = 100;
const GRID_HEIGHT = 80;

const SUPERSCRIPT_SCALE = 0.7;
const SUBSCRIPT_SCALE = 0.7;
const SUPERSCRIPT_RISE = 2.0;
const SUBSCRIPT_DROP = 1.2;

const COLORS = {
  primary: [30, 30, 30] as const,
  secondary: [80, 80, 80] as const,
  muted: [120, 120, 120] as const,
  border: [180, 180, 180] as const,
  answerBoxBg: [248, 248, 250] as const,
  answerBoxBorder: [204, 204, 204] as const,
  separator: [180, 180, 180] as const,
  linedBg: [254, 254, 255] as const,
  tableHeader: [235, 235, 240] as const,
  answerKeyRed: [180, 30, 30] as const,
};

// ============= Strip Mark Scheme Codes =============
function stripMarkCodes(text: string): string {
  if (!text) return '';
  return text
    .replace(/\s*\[(?:[MABC]\d+[, \s]*)+\]\s*/gi, ' ')
    .replace(/\[M\d+\]/g, '')
    .replace(/\[A\d+\]/g, '')
    .replace(/\[B\d+\]/g, '')
    .replace(/\[C\d+\]/g, '')
    .trim();
}

// ============= Format Units & Greek Letters =============
function formatUnits(text: string): string {
  if (!text) return '';
  let out = text;
  // Unit formatting — uses ^ notation for the baseline-shift renderer
  out = out.replace(/ms\^?-1\b/gi, 'ms^{-1}');
  out = out.replace(/ms\^?-2\b/gi, 'ms^{-2}');
  out = out.replace(/\bm\/s2\b/g, 'ms^{-2}');
  out = out.replace(/\bm\/s(?![\w^²³])/g, 'ms^{-1}');
  out = out.replace(/kgm\^?-3\b/gi, 'kgm^{-3}');
  out = out.replace(/Nm\^?-2\b/gi, 'Nm^{-2}');
  // Preserve case: \\Omega (ohm) differs from \\omega (angular frequency).
  return out;
}

// ============= Answer Box Heights (marks-adaptive, in mm) =============
function getAnswerBoxHeight(marks: number): number {
  if (marks <= 1) return 15;
  if (marks <= 2) return 25;
  if (marks <= 3) return 35;
  if (marks <= 4) return 45;
  if (marks <= 6) return 60;
  return 80;
}

// ============= Dotted line count for biology-style answers =============
function getDottedLineCount(marks: number): number {
  if (marks <= 1) return 3;
  if (marks <= 2) return 5;
  if (marks <= 3) return 8;
  if (marks <= 4) return 10;
  if (marks <= 6) return 14;
  return Math.min(marks * 2 + 4, 24);
}

// ============= Parse Math Text into Segments =============
function parseMathSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let i = 0;
  let currentNormal = '';

  while (i < text.length) {
    const char = text[i];

    if (char === '^' && i + 1 < text.length) {
      if (currentNormal) { segments.push({ type: 'normal', text: currentNormal }); currentNormal = ''; }
      i++;
      let content = '';
      if (text[i] === '{') { i++; let d = 1; while (i < text.length && d > 0) { if (text[i] === '{') d++; else if (text[i] === '}') d--; if (d > 0) content += text[i]; i++; } }
      else if (text[i] === '(') { i++; let d = 1; while (i < text.length && d > 0) { if (text[i] === '(') d++; else if (text[i] === ')') d--; if (d > 0) content += text[i]; i++; } }
      else { while (i < text.length && /[0-9a-zA-Z\-+]/.test(text[i])) { content += text[i]; i++; } }
      if (content) segments.push({ type: 'superscript', text: content });
      continue;
    }

    if (char === '_' && i + 1 < text.length) {
      const before = text.substring(Math.max(0, i - 10), i);
      const after = text.substring(i, Math.min(text.length, i + 10));
      if (before.includes('[') && after.includes('BLANK')) { currentNormal += char; i++; continue; }
      if (currentNormal) { segments.push({ type: 'normal', text: currentNormal }); currentNormal = ''; }
      i++;
      let content = '';
      if (text[i] === '{') { i++; let d = 1; while (i < text.length && d > 0) { if (text[i] === '{') d++; else if (text[i] === '}') d--; if (d > 0) content += text[i]; i++; } }
      else if (text[i] === '(') { i++; let d = 1; while (i < text.length && d > 0) { if (text[i] === '(') d++; else if (text[i] === ')') d--; if (d > 0) content += text[i]; i++; } }
      else if (/[0-9a-zA-Z]/.test(text[i])) { content = text[i]; i++; }
      if (content) segments.push({ type: 'subscript', text: content });
      continue;
    }

    currentNormal += char;
    i++;
  }

  if (currentNormal) segments.push({ type: 'normal', text: currentNormal });
  return segments;
}

// ============= Measure Math Text Width =============
function measureMathText(doc: jsPDF, text: string, baseFontSize: number): number {
  const segments = parseMathSegments(text);
  let totalWidth = 0;
  for (const seg of segments) {
    const scale = seg.type === 'normal' ? 1 : (seg.type === 'superscript' ? SUPERSCRIPT_SCALE : SUBSCRIPT_SCALE);
    doc.setFontSize(baseFontSize * scale);
    totalWidth += measurePDFNotation(doc, seg.text);
  }
  doc.setFontSize(baseFontSize);
  return totalWidth;
}

// ============= Render Math Text with Baseline Shifting =============
function renderMathText(doc: jsPDF, text: string, x: number, y: number, baseFontSize: number, color: readonly number[]): number {
  const segments = parseMathSegments(text);
  let currentX = x;
  doc.setCharSpace(0);

  for (const seg of segments) {
    doc.setTextColor(color[0], color[1], color[2]);
    if (seg.type === 'normal') {
      doc.setFontSize(baseFontSize);
      currentX = drawPDFNotation(doc, seg.text, currentX, y);
    } else if (seg.type === 'superscript') {
      doc.setFontSize(baseFontSize * SUPERSCRIPT_SCALE);
      currentX = drawPDFNotation(doc, seg.text, currentX, y - SUPERSCRIPT_RISE);
    } else {
      doc.setFontSize(baseFontSize * SUBSCRIPT_SCALE);
      currentX = drawPDFNotation(doc, seg.text, currentX, y + SUBSCRIPT_DROP);
    }
  }
  doc.setFontSize(baseFontSize);
  return currentX;
}

// ============= Word-Wrap Math Text =============
function wrapMathText(doc: jsPDF, text: string, maxWidth: number, baseFontSize: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? currentLine + ' ' + word : word;
    if (measureMathText(doc, testLine, baseFontSize) > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

// ============= Extract Embedded Table =============
function extractEmbeddedTable(questionText: string): { cleanText: string; tableData: string | null; tableCaption: string | null } {
  if (!questionText) return { cleanText: '', tableData: null, tableCaption: null };

  let tableCaption: string | null = null;
  const captionMatch = questionText.match(/(?:^|\n|\s)(Table\s*\d*[:.]\s*[^\n|]+?)(?=\s*\||\s*$|\n)/i);
  if (captionMatch) tableCaption = captionMatch[1].trim();

  const lines = questionText.split('\n');
  let tableStartIdx = -1, tableEndIdx = -1, pipeLineCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const hasPipes = line.includes('|') && (line.split('|').length >= 3);
    const isSep = /^[|:\s-]+$/.test(line) && line.includes('-');
    if (hasPipes || isSep) {
      if (tableStartIdx === -1) tableStartIdx = i;
      tableEndIdx = i;
      if (hasPipes && !isSep) pipeLineCount++;
    } else if (tableStartIdx !== -1 && tableEndIdx !== -1) break;
  }

  if (pipeLineCount < 2) {
    if (questionText.includes('||') && questionText.includes('|')) {
      const m = questionText.match(/(\|[^|]+(?:\|[^|]+)+\|\|?(?:[^|]+\|)+)/);
      if (m) {
        const ts = questionText.indexOf(m[0]);
        let cleanText = (questionText.substring(0, ts).trim() + ' ' + questionText.substring(ts + m[0].length).trim()).trim();
        if (tableCaption) cleanText = cleanText.replace(tableCaption, '').trim();
        return { cleanText, tableData: m[0].replace(/\|\|/g, '\n'), tableCaption };
      }
    }
    return { cleanText: questionText, tableData: null, tableCaption: null };
  }

  const tableLines = lines.slice(tableStartIdx, tableEndIdx + 1);
  const beforeTable = lines.slice(0, tableStartIdx).join('\n').trim();
  const afterTable = lines.slice(tableEndIdx + 1).join('\n').trim();
  let cleanText = (beforeTable + ' ' + afterTable).trim();
  if (tableCaption) cleanText = cleanText.replace(tableCaption, '').trim();

  return { cleanText, tableData: tableLines.join('\n'), tableCaption };
}

// ============= Parse Embedded MCQ Options =============
function parseEmbeddedMCQOptions(questionText: string): { cleanText: string; options: { label: string; text: string }[] } {
  if (!questionText) return { cleanText: '', options: [] };
  const firstMatch = questionText.match(/(?:^|[\s?.!])\s*([A-E])\s*[\).:]\s*/i);
  if (!firstMatch) return { cleanText: questionText, options: [] };

  const matchIndex = questionText.indexOf(firstMatch[0]);
  const firstOptionIndex = matchIndex + firstMatch[0].toUpperCase().indexOf(firstMatch[1].toUpperCase());
  const cleanText = questionText.substring(0, firstOptionIndex).trim();
  const optionsPortion = questionText.substring(firstOptionIndex).trim();

  const parts: string[] = [];
  let currentPart = '';
  let i = 0;
  while (i < optionsPortion.length) {
    const remaining = optionsPortion.substring(i);
    const newOpt = remaining.match(/^([A-E])\s*[\).:]\s*/i);
    if (newOpt && (i === 0 || /\s/.test(optionsPortion[i - 1]))) {
      if (currentPart.trim()) parts.push(currentPart.trim());
      currentPart = '';
    }
    currentPart += optionsPortion[i];
    i++;
  }
  if (currentPart.trim()) parts.push(currentPart.trim());

  const options: { label: string; text: string }[] = [];
  for (const part of parts) {
    const m = part.match(/^([A-E])\s*[\).:]\s*(.+)$/is);
    if (m) options.push({ label: m[1].toUpperCase(), text: m[2].trim() });
  }

  return options.length >= 3 ? { cleanText, options } : { cleanText: questionText, options: [] };
}

// Pipes, lettered labels and punctuation are literal inside programs. Run
// legacy embedded table and option extraction on the prose segments only.
function parseQuestionBody(value: string) {
  let table: ReturnType<typeof extractEmbeddedTable> | undefined;
  let options: ReturnType<typeof parseEmbeddedMCQOptions>['options'] = [];
  const text = protectProgrammingContent(value, prose => {
    const extracted = table ? undefined : extractEmbeddedTable(prose);
    if (extracted?.tableData) table = extracted;
    const body = extracted?.cleanText ?? prose;
    if (options.length) return body;
    const parsed = parseEmbeddedMCQOptions(body);
    options = parsed.options;
    return parsed.cleanText;
  });
  return { text, table, options };
}

// ============= Normalize MCQ options =============
type NormalizedMCQOption = { label: string; text: string };
function normalizeMCQOptions(rawOptions: unknown): NormalizedMCQOption[] {
  if (!rawOptions) return [];
  const trimOption = (value: string) => protectProgrammingContent(value, s => s.trim());
  const labels = ["A", "B", "C", "D", "E"];
  if (Array.isArray(rawOptions)) {
    if (rawOptions.every(o => typeof o === "string")) {
      return (rawOptions as string[]).map((text, idx) => ({ label: labels[idx] ?? String.fromCharCode(65 + idx), text: trimOption(text) })).filter(o => o.text.length > 0);
    }
    if (rawOptions.every(o => typeof o === "object" && o !== null)) {
      return (rawOptions as any[]).map(o => ({ label: String(o?.label ?? o?.option ?? "").trim(), text: trimOption(String(o?.text ?? o?.value ?? o?.statement ?? "")) })).filter(o => o.label.length > 0 && o.text.length > 0);
    }
    return [];
  }
  if (typeof rawOptions === "object") {
    const obj = rawOptions as Record<string, unknown>;
    const out: NormalizedMCQOption[] = [];
    for (const label of labels) { const v = obj[label]; if (typeof v === "string" && v.trim()) out.push({ label, text: trimOption(v) }); }
    return out;
  }
  return [];
}

// ============= Question Sorting & Grouping =============
function parseQuestionNumber(num: string): { main: number; sub: string; subOrder: number } {
  const match = num.trim().match(/^(\d+)\s*\(([a-z])\)$/i)
    ?? num.trim().match(/^(\d+)([a-z]?)(?:\s*[.)]\s*([ivxlcdm]+)?)?$/i);
  if (!match) { const n = parseInt(num.trim()); return { main: isNaN(n) ? 0 : n, sub: '', subOrder: 0 }; }
  const main = parseInt(match[1]);
  const sub = (match[2] || '').toLowerCase();
  return { main, sub, subOrder: sub ? sub.charCodeAt(0) - 96 : 0 };
}

function sortQuestions(questions: ExamQuestion[]): ExamQuestion[] {
  return [...questions].sort((a, b) => {
    const na = parseQuestionNumber(a.question_number), nb = parseQuestionNumber(b.question_number);
    return na.main !== nb.main ? na.main - nb.main : na.subOrder - nb.subOrder;
  });
}

function groupQuestionsByMain(questions: ExamQuestion[]): QuestionGroup[] {
  const sorted = sortQuestions(questions);
  const groups: QuestionGroup[] = [];
  let cur: QuestionGroup | null = null;
  for (const q of sorted) {
    const p = parseQuestionNumber(q.question_number);
    if (!cur || cur.mainNumber !== p.main) { if (cur) groups.push(cur); cur = { mainNumber: p.main, questions: [q], totalMarks: q.marks }; }
    else { cur.questions.push(q); cur.totalMarks += q.marks; }
  }
  if (cur) groups.push(cur);
  return groups;
}

// ============= Subject Detection =============
function getSubjectType(subject?: string): 'math' | 'science' | 'biology' | 'essay' | 'general' {
  if (!subject) return 'general';
  const s = subject.toLowerCase();
  if (['maths', 'mathematics', 'math', 'algebra', 'calculus', 'geometry', 'statistics'].some(k => s.includes(k))) return 'math';
  if (['biology', 'human biology'].some(k => s.includes(k))) return 'biology';
  if (['physics', 'chemistry'].some(k => s.includes(k))) return 'science';
  if (['english', 'history', 'literature', 'essay', 'geography', 'sociology', 'psychology', 'religious'].some(k => s.includes(k))) return 'essay';
  return 'general';
}

function getAnswerAreaType(subject?: string, _marks?: number, questionType?: string): 'blank' | 'lined' | 'grid' | 'none' | 'mcq_box' | 'dotted_lines' {
  if (questionType?.toLowerCase() === 'mcq') return 'mcq_box';
  const st = getSubjectType(subject);
  switch (st) {
    case 'math': return 'blank';
    case 'biology': return 'dotted_lines';
    case 'essay': return 'lined';
    case 'science': return 'blank';
    default: return 'blank';
  }
}

// ============= Diagram Rendering =============
async function renderDiagramToPDF(
  doc: jsPDF,
  diagramConfig: any,
  x: number,
  y: number,
  maxWidth: number,
  maxHeight: number,
): Promise<number> {
  const container = document.createElement('div');
  let root: ReturnType<typeof ReactDOM.createRoot> | null = null;
  try {
    container.style.cssText = `position:fixed;top:-9999px;left:-9999px;width:${maxWidth * 3.78}px;background:white;`;
    for (const [key, value] of Object.entries({foreground: '222 47% 11%', background: '0 0% 100%',
      card: '0 0% 100%', muted: '210 40% 96%', 'muted-foreground': '215 16% 35%', border: '215 20% 65%', primary: '221 83% 40%'})) {
      container.style.setProperty(`--${key}`, value);
    }
    document.body.appendChild(container);

    root = ReactDOM.createRoot(container);

    // Dynamically import the correct diagram component
    let DiagramComponent: any = null;
    const type = diagramConfig.type || '';

    const chemistryTypes = ['titration', 'reflux', 'electrolysis', 'dot_cross', 'chromatography'];

    if (isPhysicsDiagramType(type)) {
      const mod = await import('@/components/physics/AssessmentPhysicsFigure');
      DiagramComponent = mod.StructuredPhysicsDraw;
    } else if (isBiologyDiagram(diagramConfig)) {
      const mod = await import('@/components/biology');
      DiagramComponent = mod.BiologyDiagramDraw;
    } else if (chemistryTypes.includes(type)) {
      const mod = await import('@/components/biology');
      DiagramComponent = mod.ChemistryDiagramDraw;
    } else if (type === 'line_chart') {
      DiagramComponent = (await import('@/components/graph/LineChart')).LineChart;
    } else if (type === 'bar_chart') {
      DiagramComponent = (await import('@/components/graph/BarChart')).BarChart;
    }

    if (!DiagramComponent) {
      return 0;
    }

    root.render(
      React.createElement(DiagramComponent, {
        config: diagramConfig,
        mode: 'assessment',
        chartData: diagramConfig,
        showLabels: true,
        labelMode: 'visible',
        scale: 1,
      })
    );

    // Wait for render
    await new Promise(resolve => setTimeout(resolve, 200));

    const canvas = await html2canvas(container, {
      scale: 2,
      backgroundColor: '#ffffff',
      logging: false,
    });

    const imgData = canvas.toDataURL('image/png');
    const aspectRatio = canvas.height / canvas.width;
    const imgHeight = Math.min(maxWidth * aspectRatio, maxHeight);
    const imgWidth = imgHeight / aspectRatio;

    doc.addImage(imgData, 'PNG', x + (maxWidth - imgWidth) / 2, y, imgWidth, imgHeight);

    return imgHeight;
  } catch (error) {
    console.error('Diagram render failed:', error);
    if (isBiologyDiagram(diagramConfig) || isPhysicsDiagramType(diagramConfig?.type)) throw new Error('The saved figure could not be rendered for printing.');
    return 0;
  } finally {
    root?.unmount();
    container.remove();
  }
}

// ============= Draw Empty Axes for Graph Questions =============
function drawEmptyAxes(doc: jsPDF, x: number, y: number, width: number, height: number, config?: any) {
  // Outer border
  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.3);
  doc.rect(x, y, width, height);

  // Grid lines
  doc.setDrawColor(220, 220, 220);
  doc.setLineWidth(0.1);
  const cols = 10, rows = 8;
  for (let i = 1; i < cols; i++) { const gx = x + (width / cols) * i; doc.line(gx, y, gx, y + height); }
  for (let i = 1; i < rows; i++) { const gy = y + (height / rows) * i; doc.line(x, gy, x + width, gy); }

  // Axes
  doc.setDrawColor(80, 80, 80);
  doc.setLineWidth(0.4);
  const midX = x + width / 2, midY = y + height / 2;
  doc.line(midX, y + 2, midX, y + height - 2);
  doc.line(x + 2, midY, x + width - 2, midY);

  // Labels
  doc.setFontSize(8);
  doc.setTextColor(60, 60, 60);
  doc.text(config?.xLabel || 'x', x + width - 4, midY - 2);
  doc.text(config?.yLabel || 'y', midX + 2, y + 5);
}

// ============= Fill-in-Blank detection =============
function hasFillInBlanks(text: string): boolean {
  if (/\[\s*BLANK\s*\]/i.test(text)) return true;
  if (/_{5,}/.test(text)) return true;
  if (/\\underline\{[^}]*\}/.test(text)) return true;
  return false;
}

// ============= Text Sanitization =============
function sanitizeForPDF(text: string): string {
  let safe = text.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
  safe = safe.replace(/&[A-Za-z0-9#]+;/g, entity => {
    const map: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&mdash;': '-', '&ndash;': '-', '&hellip;': '...', '&deg;': ' degrees', '&times;': 'x', '&divide;': '/', '&plusmn;': '+/-' };
    return map[entity] || '';
  });
  safe = safe.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
  safe = safe.replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
  safe = safe.replace(/[""„‟]/g, '"');
  safe = safe.replace(/[''‚‛]/g, "'");
  safe = safe.replace(/\s+/g, ' ');
  return safe.trim();
}

// ============= Central LaTeX Cleaning =============
/** Unwrap text styles without consuming braces belonging to exponents. */
function unwrapLatexTextStyles(text: string, depth = 0): string {
  if (depth > 8) return text;
  const command = /\\(?:text|mathrm|textbf|mathbf)\s*\{/g;
  let result = '', cursor = 0;
  for (let match = command.exec(text); match; match = command.exec(text)) {
    let end = command.lastIndex, braces = 1;
    while (end < text.length && braces) {
      if (text[end] === '{') braces++;
      else if (text[end] === '}') braces--;
      end++;
    }
    if (braces) continue;
    result += text.slice(cursor, match.index) + unwrapLatexTextStyles(text.slice(command.lastIndex, end - 1), depth + 1);
    cursor = end; command.lastIndex = end;
  }
  return result + text.slice(cursor);
}

function cleanLatexForPDF(text: string): string {
  if (!text) return "";
  let cleaned = text;

  // Step 1: Strip mark scheme codes
  cleaned = stripMarkCodes(cleaned);

  // Step 2: Format units
  cleaned = formatUnits(cleaned);

  // Step 3: Handle aligned/equation blocks
  cleaned = cleaned.replace(/\$\\begin\{aligned\}([\s\S]*?)\\end\{aligned\}\$/g, (_, c) => c.replace(/\\\\/g, '  ').replace(/&/g, ' ').trim());
  cleaned = cleaned.replace(/\\begin\{aligned\}([\s\S]*?)\\end\{aligned\}/g, (_, c) => c.replace(/\\\\/g, '  ').replace(/&/g, ' ').trim());
  cleaned = cleaned.replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g, "$1");
  cleaned = cleaned.replace(/\\begin\{array\}(\{[^}]*\})?([\s\S]*?)\\end\{array\}/g, (_, _c, content) => (content || '').replace(/\\\\/g, '  ').replace(/&/g, ' ').trim());
  cleaned = cleaned.replace(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/g, (_, c) => c.replace(/\\\\/g, '  ').replace(/&/g, ' ').trim());
  cleaned = cleaned.replace(/\\begin\{[^}]+\}([\s\S]*?)\\end\{[^}]+\}/g, "$1");

  // Step 4: Strip math wrappers
  cleaned = cleaned.replace(/\$\$(.*?)\$\$/gs, "$1");
  cleaned = cleaned.replace(/\$(.*?)\$/g, "$1");
  cleaned = cleaned.replace(/\\\((.*?)\\\)/g, "$1");
  cleaned = cleaned.replace(/\\\[(.*?)\\\]/g, "$1");
  // The screen and PDF use the same plain scientific notation. Math wrappers
  // have been removed above so their symbols are normalised here as well.
  cleaned = normalisePlainNotation(cleaned);

  // Step 5: Handle fractions
  let prev = '';
  while (prev !== cleaned) { prev = cleaned; cleaned = cleaned.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)"); }

  // Step 6: sqrt
  cleaned = cleaned.replace(/\\sqrt\{([^}]+)\}/g, "sqrt($1)");
  cleaned = cleaned.replace(/\\sqrt\[(\d+)\]\{([^}]+)\}/g, "$1-root($2)");

  // Scientific Unicode uses an embedded glyph font when Helvetica cannot
  // represent it; arrows and case-sensitive Greek letters stay readable.

  // Step 9: Functions
  cleaned = cleaned.replace(/\\sin\b/g, "sin").replace(/\\cos\b/g, "cos").replace(/\\tan\b/g, "tan");
  cleaned = cleaned.replace(/\\log\b/g, "log").replace(/\\ln\b/g, "ln").replace(/\\lim\b/g, "lim");

  // Step 10: Balanced text styles retain nested ^{...}/_{...} groups.
  cleaned = unwrapLatexTextStyles(cleaned);

  // Step 11: Spacing
  cleaned = cleaned.replace(/\\quad/g, "  ").replace(/\\qquad/g, "    ");
  cleaned = cleaned.replace(/\\[,;!]/g, " ").replace(/\\ /g, " ");

  // Step 12: Remove remaining LaTeX
  cleaned = cleaned.replace(/\$/g, "");
  cleaned = cleaned.replace(/\\[a-zA-Z]+\{[^}]*\}/g, "");
  cleaned = cleaned.replace(/\\[a-zA-Z]+/g, "");

  // Step 13: Clean braces (but preserve ^{} and _{})
  cleaned = cleaned.replace(/(?<![_^])\{([^{}]*)\}/g, "$1");

  // Step 14: Unicode super/sub → ^{}/_{} notation
  const superMap: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+', 'ⁿ': 'n' };
  const subMap: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₋': '-', '₊': '+', 'ₙ': 'n' };

  const superRx = new RegExp(`[${Object.keys(superMap).join('')}]+`, 'g');
  cleaned = cleaned.replace(superRx, m => `^{${m.split('').map(c => superMap[c] || c).join('')}}`);
  const subRx = new RegExp(`[${Object.keys(subMap).join('')}]+`, 'g');
  cleaned = cleaned.replace(subRx, m => `_{${m.split('').map(c => subMap[c] || c).join('')}}`);

  cleaned = cleaned.replace(/\s+/g, " ");
  return sanitizeForPDF(cleaned);
}

// ============= MAIN PDF GENERATION =============
export async function generateExamPDF(
  examData: ExamData,
  options: PDFOptions = {}
): Promise<jsPDF> {
  const {
    includeAnswerKey = false,
    includeWorkingSpace = true,
    showMarks = true,
    answerStyle,
    includeDiagrams = true,
  } = options;

  const booklet = readPublicGuidedStimulus(examData.insert_figures);

  // The screen and PDF share a validated source. Never export conflicting data.
  examData = { ...examData, questions: examData.questions.map(question => {
    const rawDiagram = rawPhysicsFigure(question) as any;
    const physicsFigure = resolveAssessmentPhysicsFigure(question, examData.subject, examData.generation_context);
    if (physicsFigure.status === 'missing') throw new Error(`Q${question.question_number}: the saved Physics figure is unavailable. Please report this question.`);
    const physicsDiagram = physicsFigure.status === 'ready' && physicsFigure.source === 'saved' ? physicsFigure.config : undefined;
    if (question.response_definition) return { ...question, diagramConfig: physicsDiagram };
    const resources = requireConsistentResources(question);
    const biologyDiagram = savedBiologyDiagram(question);
    if (isBiologyDiagram(rawDiagram) && !biologyDiagram) throw new Error(`Q${question.question_number}: the saved Biology figure is inconsistent.`);
    const candidateDiagram = resources.essay ?? resources.passage ?? biologyDiagram ?? physicsDiagram
      ?? (resources.chart?.type !== 'data_table' ? resources.chart : null)
      ?? (['data_table', 'physics_no_figure'].includes(rawDiagram?.type) ? undefined : rawDiagram);
    const decorativeCircuit = /physics/i.test(examData.subject ?? '') && ['circuit','circuit_diagram','dual'].includes(candidateDiagram?.type)
      && !needsCircuitTopology(resources.text);
    return {
      ...question,
      question_text: resources.text,
      table_data: resources.table ? JSON.stringify([
        resources.table.headers.map((h, i) => formatHeaderUnit(h, resources.table!.units?.[i])),
        ...resources.table.rows,
      ]) : question.table_data,
      table_caption: resources.table?.caption,
      diagramConfig: decorativeCircuit ? undefined : candidateDiagram,
    };
  }) };
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.setCharSpace(0);

  let yPosition = MARGIN;
  let currentPage = 1;
  let figureCount = 1;

  const display = biologyPaperDisplay(examData.generation_context);
  const paperLabel = display && (display.plan.courseId === 'pearson_edexcel_alevel_biology_b_9bi0' || display.plan.courseId === OCR_ALEVEL_BIOLOGY_ID || (display.plan.courseId === 'aqa_alevel_biology_7402' && ['paper_2','paper_3'].includes(display.plan.paperId))) ? display.label : edexcelBiologyBPaperLabel(examData.generation_context)??ocrUnifiedPaperLabel(examData.generation_context);
  const questionGroups = groupQuestionsByMain(examData.questions);
  const choiceSections = display?.plan.choiceSections ?? examData.choiceSections ?? [];
  const totalMarks = choiceSections.length
    ? display?.plan.totalMarks ?? examData.total_marks
    : examData.questions.reduce((sum, q) => sum + (q.marks || 0), 0);
  if (choiceSections.length && (totalMarks === undefined || !Number.isInteger(totalMarks) || totalMarks <= 0))
    throw Error("A choice paper needs a verified mark total.");

  // ============= Helpers =============
  const setColor = (color: readonly number[], type: "text" | "draw" | "fill" = "text") => {
    if (type === "text") doc.setTextColor(color[0], color[1], color[2]);
    else if (type === "draw") doc.setDrawColor(color[0], color[1], color[2]);
    else doc.setFillColor(color[0], color[1], color[2]);
  };

  const addNewPage = () => { doc.addPage(); currentPage++; yPosition = MARGIN; doc.setCharSpace(0); };

  const getRemainingSpace = (): number => A4_HEIGHT - yPosition - FOOTER_HEIGHT;

  const ensureSpace = (needed: number) => { if (getRemainingSpace() < needed) addNewPage(); };

  const drawQuestionDiagram = async (question: ExamQuestion) => {
    if (!includeDiagrams || !question.diagramConfig || isComprehensionResource(question.diagramConfig) || isBiologyEssayResource(question.diagramConfig)) return;
    ensureSpace(130);
    const diagramWidth = CONTENT_WIDTH * 0.6;
    const diagramX = MARGIN + (CONTENT_WIDTH - diagramWidth) / 2;
    const diagramHeight = await renderDiagramToPDF(doc, question.diagramConfig, diagramX, yPosition, diagramWidth, getRemainingSpace() - 8);
    if (diagramHeight <= 0) return;
    doc.setFontSize(8); doc.setFont('helvetica', 'italic'); setColor(COLORS.muted);
    doc.text(`Figure ${figureCount}`, MARGIN + CONTENT_WIDTH / 2, yPosition + diagramHeight + 3, { align: 'center' });
    figureCount++;
    yPosition += diagramHeight + 8;
  };

  // ============= Page Header (every page except cover) =============
  const drawPageHeader = () => {
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    setColor(COLORS.primary);
    doc.text(examData.title, MARGIN, 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    setColor(COLORS.secondary);
    const rightText = [examData.subject, examData.qualification_level].filter(Boolean).join(' | ');
    if (rightText) doc.text(rightText, A4_WIDTH - MARGIN, 15, { align: "right" });

    setColor(COLORS.separator, "draw");
    doc.setLineWidth(0.3);
    doc.line(MARGIN, HEADER_Y, A4_WIDTH - MARGIN, HEADER_Y);

    yPosition = HEADER_Y + 8;
  };

  // ============= Page Numbers & Footer =============
  const addPageNumbers = () => {
    const pageCount = doc.getNumberOfPages();
    const disclaimer = "Original AI-generated content for educational practice. Not affiliated with or endorsed by any official examination board.";
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setCharSpace(0);

      setColor(COLORS.separator, "draw");
      doc.setLineWidth(0.3);
      doc.line(MARGIN, A4_HEIGHT - 18, A4_WIDTH - MARGIN, A4_HEIGHT - 18);

      doc.setFontSize(6);
      doc.setFont("helvetica", "italic");
      setColor(COLORS.muted);
      doc.text(disclaimer, A4_WIDTH / 2, A4_HEIGHT - 14, { align: "center" });

      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      if (i > 1) {
        doc.text(`Page ${i - 1} of ${pageCount - 1}`, A4_WIDTH / 2, A4_HEIGHT - 8, { align: "center" });
      }
    }
  };

  // ============= Format marks display =============
  const formatParentMarks = (marks: number): string => `[${marks} mark${marks !== 1 ? 's' : ''}]`;
  const formatSubMarks = (marks: number): string => `(${marks} mark${marks !== 1 ? 's' : ''})`;

  // ============= Cover Page =============
  const drawCoverPage = () => {
    yPosition = 50;

    // Title
    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    setColor(COLORS.primary);
    const titleLines = doc.splitTextToSize(examData.title.toUpperCase(), CONTENT_WIDTH);
    titleLines.forEach((line: string, idx: number) => {
      doc.text(line, A4_WIDTH / 2, yPosition + idx * 9, { align: "center" });
    });
    yPosition += titleLines.length * 9 + 6;

    // Subject line
    if (paperLabel || examData.subject || examData.qualification_level) {
      doc.setFontSize(paperLabel ? 11 : 13);
      doc.setFont("helvetica", "normal");
      setColor(COLORS.secondary);
      const parts = [examData.subject, examData.qualification_level].filter(Boolean);
      if(edexcelBiologyBPaperLabel(examData.generation_context)){
        const lines=doc.splitTextToSize(paperLabel!,CONTENT_WIDTH);
        doc.text(lines,A4_WIDTH/2,yPosition,{align:'center'});
        yPosition+=Math.max(12,lines.length*5+7);
      }else{
        doc.text(paperLabel ?? parts.join('  ·  '), A4_WIDTH / 2, yPosition, { align: "center" });
        yPosition += 12;
      }
    }

    // Separator
    setColor(COLORS.separator, "draw");
    doc.setLineWidth(1);
    doc.line(MARGIN, yPosition, A4_WIDTH - MARGIN, yPosition);
    yPosition += 15;

    // Candidate info
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    setColor(COLORS.primary);

    doc.text("Candidate Name:", MARGIN, yPosition);
    setColor(COLORS.border, "draw");
    doc.setLineWidth(0.5);
    doc.line(MARGIN + 38, yPosition + 1, A4_WIDTH / 2 - 5, yPosition + 1);

    setColor(COLORS.primary);
    doc.text("Candidate Number:", A4_WIDTH / 2 + 5, yPosition);
    setColor(COLORS.border, "draw");
    doc.line(A4_WIDTH / 2 + 48, yPosition + 1, A4_WIDTH - MARGIN, yPosition + 1);
    yPosition += 15;

    // Separator
    setColor(COLORS.separator, "draw");
    doc.setLineWidth(0.5);
    doc.line(MARGIN, yPosition, A4_WIDTH - MARGIN, yPosition);
    yPosition += 12;

    // Total marks & time
    doc.setFont("helvetica", "bold");
    setColor(COLORS.primary);
    doc.setFontSize(11);
    doc.text(`Total Marks: ${totalMarks}`, MARGIN, yPosition);
    if(edexcelBiologyBPaperLabel(examData.generation_context)&&display){
      yPosition+=7;
      doc.text(`Time Allowed: ${display.plan.durationMinutes} minutes`,MARGIN,yPosition);
    }
    if (examData.time_allowed) {
      doc.text(`Time: ${examData.time_allowed} minutes`, A4_WIDTH - MARGIN, yPosition, { align: "right" });
    }
    yPosition += 18;

    // Instructions
    const drawSection = (title: string, items: string[]) => {
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      setColor(COLORS.primary);
      doc.text(title, MARGIN, yPosition);
      yPosition += 8;

      doc.setFontSize(10);
      doc.setFont("helvetica", "normal");
      for (const item of items) {
        doc.text("•", MARGIN + 3, yPosition);
        const lines = doc.splitTextToSize(item, CONTENT_WIDTH - 12);
        lines.forEach((line: string, idx: number) => { doc.text(line, MARGIN + 8, yPosition + idx * LINE_HEIGHT); });
        yPosition += lines.length * LINE_HEIGHT + 2;
      }
      yPosition += 6;
    };

    drawSection("Instructions", [
      "Use black ink or ball-point pen.",
      choiceSections.length ? "Answer the required number in each choice section. Answer every question outside those sections."
        : examData.questions.some(q => readBiologyEssay(q).essay) ? "Answer all structured questions and ONE essay title (A or B)." : "Answer all questions.",
      ...(booklet.length ? ["Use the resource insert when a question directs you to it."] : []),
      "Answer the questions in the spaces provided — there may be more space than you need.",
      "Show all stages of your working clearly.",
      "Diagrams are NOT accurately drawn, unless otherwise indicated.",
    ]);

    drawSection("Information", [
      `This paper has ${questionGroups.length} questions.`,
      `The total mark for this paper is ${totalMarks}.`,
      "The marks for each question are shown in brackets — use this as a guide as to how much time to spend on each question.",
    ]);

    drawSection("Advice", [
      "Read each question carefully before you start to answer it.",
      ...(choiceSections.length ? [] : ["Try to answer every question."]),
      "Check your answers if you have time at the end.",
    ]);

    // Generated date
    yPosition = Math.min(yPosition + 5, A4_HEIGHT - 30);
    setColor(COLORS.separator, "draw");
    doc.setLineWidth(0.3);
    doc.line(MARGIN, yPosition, A4_WIDTH - MARGIN, yPosition);
    yPosition += 6;
    doc.setFontSize(7);
    doc.setFont("helvetica", "italic");
    setColor(COLORS.muted);
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, MARGIN, yPosition);
    // The common footer already prints the exam-board disclaimer.
  };

  // ============= Render Table =============
  const renderTable = (
    tableData: string,
    x: number,
    y: number,
    caption?: string | null,
    { inBooklet = false } = {},
  ): number => {
    if (!tableData) return y;
    let currentY = y + 10;

    let rows: string[][] = [];
    try {
      const parsed = JSON.parse(tableData);
      if (Array.isArray(parsed)) rows = parsed.map(r => Array.isArray(r) ? r.map(c => String(c ?? '')) : [String(r ?? '')]);
    } catch {
      let lines = tableData.split('\n').filter(l => l.trim());
      rows = lines.map(line => {
        if (line.includes('|')) { const cells = line.split('|'); if (cells[0]?.trim() === '') cells.shift(); if (cells[cells.length - 1]?.trim() === '') cells.pop(); return cells.map(c => c.trim()); }
        return [line.trim()];
      }).filter(r => r.length > 0 && !r.every(c => /^[-:]*$/.test(c)));
    }
    if (rows.length === 0) return y;

    const cleanCell = (value: string) => inBooklet ? value.replace(/[\r\n]+/g, ' ') : cleanLatexForPDF(value);

    const maxCols = Math.max(...rows.map(r => r.length));
    const minimumRowHeight = 12;
    const cellPadding = inBooklet ? 2 : 4;
    const fontSize = inBooklet ? 8 : 9;
    const rowLineHeight = inBooklet ? 3.5 : 5;
    const colWidths: number[] = [];
    for (let j = 0; j < maxCols; j++) {
      let maxW = 25;
      for (const [index, row] of rows.entries()) {
        doc.setFont('helvetica', index === 0 ? 'bold' : 'normal');
        doc.setFontSize(fontSize);
        const text = cleanCell(row[j] ?? '');
        const width = inBooklet ? measurePDFNotation(doc, text) : measureMathText(doc, text, fontSize);
        maxW = Math.max(maxW, width + cellPadding * 2);
      }
      colWidths.push(maxW);
    }
    const total = colWidths.reduce((a, b) => a + b, 0);
    const maxTW = inBooklet ? CONTENT_WIDTH : CONTENT_WIDTH - 20;
    if (total > maxTW) {
      for (let j = 0; j < colWidths.length; j++) {
        // Wide booklet tables still need room to read every column. Scaling
        // by content alone can shrink a narrow column below its own padding.
        colWidths[j] = inBooklet ? maxTW / maxCols : colWidths[j] * maxTW / total;
      }
    }

    const totalH = (rows.length * minimumRowHeight) + (caption ? 18 : 0) + 24;
    if (!inBooklet && currentY + totalH > A4_HEIGHT - FOOTER_HEIGHT - 20) {
      addNewPage(); drawPageHeader(); currentY = yPosition + 10;
    }

    if (caption) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); setColor(COLORS.primary);
      const lines = wrapPDFContent(doc, caption, maxTW, prose => wrapMathText(doc, cleanLatexForPDF(prose), maxTW, 10));
      for (const line of lines) {
        if (currentY > A4_HEIGHT - FOOTER_HEIGHT - 15) {
          addNewPage(); drawPageHeader(); currentY = yPosition;
          doc.setFont('helvetica', 'bold'); doc.setFontSize(10); setColor(COLORS.primary);
        }
        drawPDFLine(doc, line, x, currentY, prose => renderMathText(doc, prose, x, currentY, 10, COLORS.primary));
        currentY += LINE_HEIGHT;
      }
      currentY += 4;
    }

    const measureRow = (row: string[], isHeader: boolean) => {
      doc.setFont('helvetica', isHeader ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      const cellLines = colWidths.map((width, j) => {
        const inner = width - cellPadding * 2;
        return wrapPDFContent(doc, row[j] ?? '', inner, prose => inBooklet
          ? wrapPDFNotation(doc, cleanCell(prose), inner)
          : wrapMathText(doc, cleanCell(prose), inner, fontSize));
      });
      return { cellLines, rowHeight: Math.max(minimumRowHeight, ...cellLines.map(lines => lines.length * rowLineHeight + 2 * cellPadding)) };
    };
    const drawRow = ({ cellLines, rowHeight }: ReturnType<typeof measureRow>, isHeader: boolean) => {
      const rowY = currentY;
      let cellX = x;
      for (let j = 0; j < maxCols; j++) {
        const cw = colWidths[j];
        setColor(isHeader ? [230, 235, 245] : [255, 255, 255], "fill");
        doc.rect(cellX, rowY, cw, rowHeight, "F");
        setColor(COLORS.border, "draw");
        doc.setLineWidth(isHeader ? 0.5 : 0.3);
        doc.rect(cellX, rowY, cw, rowHeight, "D");
        doc.setFont("helvetica", isHeader ? "bold" : "normal");
        doc.setFontSize(fontSize);
        cellLines[j].forEach((line, index) => {
          const baseline = rowY + cellPadding + 3 + index * rowLineHeight;
          setColor(COLORS.primary);
          drawPDFLine(doc, line, cellX + cellPadding, baseline, inBooklet ? undefined :
            text => renderMathText(doc, text, cellX + cellPadding, baseline, fontSize, COLORS.primary));
        });
        cellX += cw;
      }
      currentY += rowHeight;
    };
    const header = measureRow(rows[0], true);
    const bottom = A4_HEIGHT - FOOTER_HEIGHT - 20;
    for (let i = 0; i < rows.length; i++) {
      const row = i === 0 ? header : measureRow(rows[i], false);
      const needed = row.rowHeight + (inBooklet && i === 0 && rows[1] ? measureRow(rows[1], false).rowHeight : 0);
      if (currentY + needed > bottom) {
        addNewPage(); drawPageHeader(); currentY = yPosition + 10;
        if (inBooklet && i > 0) drawRow(header, true);
        if (inBooklet && currentY + needed > bottom)
          throw new Error('A resource insert table row is too long to print.');
      }
      drawRow(row, i === 0);
    }

    return currentY + 12;
  };

  // ============= Draw Dotted Lines =============
  const drawDottedLines = (x: number, y: number, width: number, numLines: number, marks?: number): number => {
    for (let i = 0; i < numLines; i++) {
      const lineY = y + (i * BIOLOGY_LINE_SPACING);
      if (lineY > A4_HEIGHT - FOOTER_HEIGHT - 15) {
        doc.setLineDashPattern([], 0);
        addNewPage(); drawPageHeader();
        return drawDottedLines(x, yPosition, width, numLines - i, marks);
      }
      doc.setLineDashPattern([1, 2], 0);
      setColor(COLORS.border, "draw");
      doc.setLineWidth(0.3);
      doc.line(x, lineY, x + width - 15, lineY);
      if (i === numLines - 1 && marks) {
        doc.setLineDashPattern([], 0);
        setColor(COLORS.primary);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.text(formatSubMarks(marks), x + width, lineY, { align: "right" });
      }
    }
    doc.setLineDashPattern([], 0);
    return y + (numLines * BIOLOGY_LINE_SPACING) + 5;
  };

  // ============= Draw Answer Box =============
  const drawAnswerBox = (x: number, y: number, width: number, height: number, areaType: string, marks?: number): number => {
    if (areaType === 'none' || areaType === 'minimal') return y;

    if (areaType === 'mcq_box') {
      doc.setFontSize(10); doc.setFont("helvetica", "normal"); setColor(COLORS.primary);
      doc.text("Your answer", x, y + 5);
      setColor(COLORS.answerBoxBorder, "draw"); doc.setLineWidth(0.5);
      doc.rect(x + 26, y, 12, 8, "D");
      if (marks) { doc.setFontSize(10); setColor(COLORS.primary); doc.text(formatSubMarks(marks), x + 42, y + 5); }
      return y + 14;
    }

    if (areaType === 'dotted_lines') {
      return drawDottedLines(x, y, width, getDottedLineCount(marks || 3), marks);
    }

    // Box answer area
    setColor(COLORS.answerBoxBg, "fill");
    doc.rect(x, y, width, height, "F");
    setColor(COLORS.answerBoxBorder, "draw");
    doc.setLineWidth(0.4);
    doc.rect(x, y, width, height, "D");

    doc.setFontSize(8); doc.setFont("helvetica", "italic"); setColor(COLORS.muted);
    const label = marks ? `Working space / Answer ${formatSubMarks(marks)}` : "Working space / Answer:";
    doc.text(label, x + 3, y + 5);

    if (areaType === 'lined') {
      const startY = y + 12, lineCount = Math.floor((height - 15) / 8);
      setColor([220, 220, 225], "draw"); doc.setLineWidth(0.15);
      for (let i = 0; i < lineCount; i++) doc.line(x + 3, startY + i * 8, x + width - 3, startY + i * 8);
    } else if (areaType === 'grid') {
      const startX = x + 3, startY = y + 12, gw = width - 6, gh = height - 15;
      setColor([230, 230, 235], "draw"); doc.setLineWidth(0.1);
      for (let i = 0; i <= Math.floor(gw / 5); i++) doc.line(startX + i * 5, startY, startX + i * 5, startY + gh);
      for (let i = 0; i <= Math.floor(gh / 5); i++) doc.line(startX, startY + i * 5, startX + gw, startY + i * 5);
    }

    return y + height;
  };

  // ============= Render question text lines =============
  const renderQuestionLines = (text: string, x: number, startY: number, maxWidth: number, blankMarks?: number): number => {
    doc.setFontSize(10);
    const lines = wrapPDFContent(doc, text, maxWidth, prose => {
      const cleaned = cleanLatexForPDF(prose);
      return blankMarks !== undefined && hasFillInBlanks(cleaned) ? [cleaned] : wrapMathText(doc, cleaned, maxWidth, 10);
    });
    let curY = startY;
    for (const line of lines) {
      if (curY > A4_HEIGHT - FOOTER_HEIGHT - 15) { addNewPage(); drawPageHeader(); curY = yPosition; }
      if (blankMarks !== undefined && typeof line === 'string' && hasFillInBlanks(line)) {
        curY = renderTextWithBlanks(line, x, curY, maxWidth, blankMarks);
        continue;
      }
      doc.setFont("helvetica", "normal"); doc.setFontSize(10); setColor(COLORS.primary);
      drawPDFLine(doc, line, x, curY, prose => renderMathText(doc, prose, x, curY, 10, COLORS.primary));
      curY += LINE_HEIGHT;
    }
    return curY;
  };

  const drawResourceInsert = () => {
    if (!booklet.length) return;
    const nextPage = () => { addNewPage(); drawPageHeader(); };
    const print = (text: string, size = 10, style = 'normal') => {
      doc.setFont('helvetica', style);
      doc.setFontSize(size);
      for (const line of wrapPDFContent(doc, text, CONTENT_WIDTH)) {
        if (getRemainingSpace() < LINE_HEIGHT + 4) nextPage();
        doc.setFont('helvetica', style);
        doc.setFontSize(size);
        setColor(COLORS.primary);
        drawPDFLine(doc, line, MARGIN, yPosition);
        yPosition += LINE_HEIGHT;
      }
    };
    nextPage();
    print('Resource insert', 15, 'bold');
    yPosition += 6;
    for (const [index, figure] of booklet.entries()) {
      if (getRemainingSpace() < 60) nextPage();
      const previous = booklet[index - 1]?.stimulusScope;
      if (previous?.kind !== figure.stimulusScope.kind || previous?.id !== figure.stimulusScope.id) {
        print(figure.stimulusScope.title, 12, 'bold');
        yPosition += 2;
      }
      print(`${figure.displayLabel} — ${figure.title}`, 11, 'bold');
      yPosition += 2;
      if (figure.type === 'text_extract') {
        for (const paragraph of figure.paragraphs) {
          print(paragraph);
          yPosition += 2;
        }
        print(figure.sourceLine, 9, 'italic');
      } else {
        yPosition = renderTable(JSON.stringify([figure.columns, ...figure.rows]), MARGIN, yPosition - 4, null, { inBooklet: true });
        if (figure.unitsNote) print(figure.unitsNote, 9, 'italic');
      }
      yPosition += 8;
    }
  };

  // ============= Fill-in-blank rendering =============
  const renderTextWithBlanks = (text: string, startX: number, startY: number, maxWidth: number, marks?: number): number => {
    const BLANK_W = 30, BLANK_H = 6;
    const BLANK_REGEX = /\[\s*BLANK\s*\]/gi;
    const parts = text.split(BLANK_REGEX);
    const blankCount = (text.match(BLANK_REGEX) || []).length;
    let curX = startX, curY = startY;

    doc.setFont("helvetica", "normal"); doc.setFontSize(10);

    for (let i = 0; i < parts.length; i++) {
      if (parts[i]) {
        for (const word of parts[i].split(/\s+/).filter(w => w)) {
          const ww = measureMathText(doc, word + ' ', 10);
          if (curX + ww > startX + maxWidth) { curX = startX; curY += LINE_HEIGHT; if (curY > A4_HEIGHT - FOOTER_HEIGHT - 15) { addNewPage(); drawPageHeader(); curY = yPosition; } }
          curX = renderMathText(doc, word + ' ', curX, curY, 10, COLORS.primary);
        }
      }
      if (i < blankCount) {
        if (curX + BLANK_W + 5 > startX + maxWidth) { curX = startX; curY += LINE_HEIGHT; }
        setColor(COLORS.answerBoxBorder, "draw"); doc.setLineWidth(0.4);
        doc.rect(curX, curY - BLANK_H + 1.5, BLANK_W, BLANK_H, "D");
        setColor([250, 250, 252], "fill");
        doc.rect(curX + 0.2, curY - BLANK_H + 1.7, BLANK_W - 0.4, BLANK_H - 0.4, "F");
        curX += BLANK_W + 3;
      }
    }

    if (marks) { doc.setFontSize(10); setColor(COLORS.secondary); doc.text(formatSubMarks(marks), startX + maxWidth + 5, curY); }
    return curY + LINE_HEIGHT + 2;
  };

  // ============= Draw a single question group =============
  let previousPaperQuestion: string | undefined;
  const drawQuestionGroup = async (group: QuestionGroup) => {
    // Keep OCR single-select stems, resources and choices together when the
    // complete item fits a page. Reserve the answer box as well as the choices.
    const first = group.questions[0];
    if(display?.plan.courseId===OCR_ALEVEL_BIOLOGY_ID && first?.question_type==='mcq'){
      const stemHeight=wrapMathText(doc,cleanLatexForPDF(first.question_text),CONTENT_WIDTH-15,10).length*LINE_HEIGHT;
      const optionHeight=normalizeMCQOptions(first.options).reduce((sum,o)=>sum+Math.max(1,wrapMathText(doc,cleanLatexForPDF(o.text),CONTENT_WIDTH-28,10).length)*LINE_HEIGHT+4,0);
      let tableHeight=0;
      if(first.table_data){try{const rows=JSON.parse(first.table_data);tableHeight=Array.isArray(rows)?rows.length*18+35:140;}catch{tableHeight=140;}}
      const resourceHeight=tableHeight+(includeDiagrams&&first.diagramConfig?130:0);
      const needed=25+stemHeight+optionHeight+resourceHeight+24;
      if(getRemainingSpace()<Math.min(needed,A4_HEIGHT-FOOTER_HEIGHT-HEADER_Y-8)) {addNewPage();drawPageHeader();}
    }else if(first?.table_data || extractEmbeddedTable(proseOnly(first?.question_text ?? '')).tableData)ensureSpace(140);
    const firstNumber = group.questions[0]?.question_number ?? '';
    const choice = choiceSections.find(section => section.parentIds[0] === String(group.mainNumber));
    const heading = gatewaySectionHeading(examData.generation_context, firstNumber, previousPaperQuestion);
    if (choice || heading) {
      ensureSpace(35);
      doc.setFontSize(12); doc.setFont('helvetica', 'bold'); setColor(COLORS.primary);
      doc.text(choice?.title ?? heading!.replace('—', '-'), MARGIN, yPosition);
      yPosition += 10;
      if (choice) {
        doc.setFontSize(10); doc.setFont('helvetica', 'normal');
        doc.text(`Answer ${choice.answerCount} of ${choice.parentIds.length} questions in this section.`, MARGIN, yPosition);
        yPosition += 8;
      }
    }
    previousPaperQuestion = group.questions[group.questions.length - 1]?.question_number;
    // Question number header
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    setColor(COLORS.primary);
    doc.text(`Question ${group.mainNumber}`, MARGIN, yPosition);

    if (showMarks) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      setColor(COLORS.secondary);
      doc.text(formatParentMarks(group.totalMarks), A4_WIDTH - MARGIN, yPosition, { align: "right" });
    }

    yPosition += 3;
    setColor(COLORS.separator, "draw"); doc.setLineWidth(0.3);
    doc.line(MARGIN, yPosition, A4_WIDTH - MARGIN, yPosition);
    yPosition += 8;

    // Text is printed once per group, independent of optional diagram capture.
    // Checking all siblings also refuses conflicting copies before exporting.
    for (const reading of comprehensionInsertFigures(group.questions)) {
      ensureSpace(25);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); setColor(COLORS.primary);
      yPosition = renderQuestionLines(`Reading passage: ${reading.title}`, MARGIN + 5, yPosition, CONTENT_WIDTH - 10);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
      for (let p = 0; p < reading.paragraphs.length; p++) {
        yPosition = renderQuestionLines(`${p + 1}. ${responseFragment(reading.paragraphs[p])}`, MARGIN + 5, yPosition, CONTENT_WIDTH - 10);
        yPosition += 2;
      }
      yPosition += 5;
    }

    for (let i = 0; i < group.questions.length; i++) {
      const question = group.questions[i];
      const parsed = parseQuestionNumber(question.question_number);
      const isSubQ = parsed.sub !== '';
      const responseNotice = biologyResponseNotice(examData.generation_context, question.question_number);

      const { text, table, options: embeddedOptions } = parseQuestionBody(question.question_text);

      if (i > 0) ensureSpace(question.table_data || table?.tableData ? 140 : 40);
      if (getRemainingSpace() < 40) {
        addNewPage(); drawPageHeader();
        doc.setFontSize(10); doc.setFont("helvetica", "italic"); setColor(COLORS.muted);
        doc.text(`Question ${group.mainNumber} continued`, MARGIN, yPosition);
        yPosition += 10;
      }

      const textIndent = isSubQ ? MARGIN + 10 : MARGIN + 8;
      const baseTextWidth = CONTENT_WIDTH - (isSubQ ? 20 : 15);

      // Sub-question label
      if (isSubQ) {
        doc.setFontSize(10); doc.setFont("helvetica", "bold"); setColor(COLORS.primary);
        doc.text(`(${parsed.sub})${responseNotice ? '*' : ''}`, MARGIN + 5, yPosition);
        if (showMarks && question.marks) {
          doc.setFont("helvetica", "normal"); setColor(COLORS.secondary);
          doc.text(formatSubMarks(question.marks), A4_WIDTH - MARGIN, yPosition, { align: "right" });
        }
        yPosition += 6;
      }

      if (responseNotice) {
        doc.setFontSize(9); doc.setFont('helvetica', 'italic'); setColor(COLORS.secondary);
        doc.text(responseNotice, textIndent, yPosition);
        yPosition += 6;
      }

      if (question.response_definition) {
        yPosition = renderQuestionLines(question.question_text,textIndent,yPosition,baseTextWidth-5)+4;
        await drawQuestionDiagram(question);
        yPosition = drawResponsePDF(doc,question,{
          x:textIndent,y:yPosition,width:baseTextWidth-5,bottom:A4_HEIGHT-FOOTER_HEIGHT-5,
          nextPage:()=>{addNewPage();drawPageHeader();return yPosition;},text:cleanLatexForPDF,
        });
        continue;
      }

      // MCQ options
      let mcqOptions = normalizeMCQOptions(question.options);
      const isOcrAlevelMcq = display?.plan.courseId === OCR_ALEVEL_BIOLOGY_ID && question.question_type === 'mcq';
      const authoritativeChoices = isOcrAlevelMcq || (isGenericPlan(display?.plan) && question.question_type === 'mcq');
      const binary = authoritativeChoices && display?.plan.parts.find(p =>
        p.questionNumber === String(question.question_number))?.mcqStyle === 'true_false';
      if (authoritativeChoices) {
        const savedChoices = coerceMcqOptions({options:question.options});
        if (!savedChoices || (binary ? !isTrueFalsePair(savedChoices) :
            savedChoices.length !== 4 || savedChoices.some(option => !option.trim()) || new Set(savedChoices.map(mcqComparable)).size !== 4))
          throw new Error(`Q${question.question_number}: ${binary ? "true/false" : "four distinct"} saved choices are required for export.`);
        mcqOptions = savedChoices.map((text,index) => ({label:String.fromCharCode(65+index),text}));
      }
      if (embeddedOptions.length >= 3) {
        // Export must preserve the exact saved A-D order used for marking.
        if(authoritativeChoices && JSON.stringify(embeddedOptions.map(o=>mcqComparable(o.text)))!==JSON.stringify(mcqOptions.map(o=>mcqComparable(o.text))))throw new Error(`Q${question.question_number}: inline and saved choices disagree; export stopped.`);
        if(!authoritativeChoices)mcqOptions = embeddedOptions;
      }
      const isMCQ = binary || mcqOptions.length >= 3;

      // Table data
      if (table?.tableData) yPosition = renderTable(table.tableData, textIndent, yPosition, table.tableCaption);
      if (question.table_data) yPosition = renderTable(question.table_data, textIndent, yPosition, question.table_caption);

      // Question text
      const textWidth = baseTextWidth - 5;
      const isFillInBlank = hasFillInBlanks(cleanLatexForPDF(proseOnly(text)));
      yPosition = renderQuestionLines(text, textIndent, yPosition, textWidth, isFillInBlank ? question.marks : undefined);
      if (!isFillInBlank) yPosition += 3;

      const essay = readBiologyEssay(question).essay;
      if (essay) {
        for (const [index, title] of essay.titles.entries()) {
          yPosition = renderQuestionLines(`${index === 0 ? 'EITHER' : 'OR'} - Title ${title.id}: ${title.title}`, textIndent, yPosition, textWidth) + 3;
        }
        yPosition = renderQuestionLines('Write ONE essay. Indicate your chosen title: A / B', textIndent, yPosition, textWidth) + 3;
      }

      // ============= DIAGRAM RENDERING =============
      await drawQuestionDiagram(question);

      // Graph axes for graph questions
      if (question.requires_graph || ['graph_sketch', 'graph_plotting'].includes(question.question_type)) {
        ensureSpace(GRID_HEIGHT + 15);
        const graphX = MARGIN + (CONTENT_WIDTH - GRID_WIDTH) / 2;
        drawEmptyAxes(doc, graphX, yPosition, GRID_WIDTH, GRID_HEIGHT, question.graph_range ? {
          xLabel: 'x', yLabel: 'y'
        } : undefined);
        yPosition += GRID_HEIGHT + 10;
      }

      // MCQ answer box
      if (isMCQ) {
        if(isOcrAlevelMcq){
          const choicesHeight=mcqOptions.reduce((sum,opt)=>sum+Math.max(1,wrapMathText(doc,cleanLatexForPDF(opt.text),baseTextWidth-18,10).length)*LINE_HEIGHT+4,0)+24;
          if(getRemainingSpace()<choicesHeight&&choicesHeight<A4_HEIGHT-FOOTER_HEIGHT-HEADER_Y-8){
            addNewPage();drawPageHeader();
            doc.setFont('helvetica','bold');doc.setFontSize(10);
            doc.text(`Question ${question.question_number} - choices (continued)`,textIndent,yPosition);yPosition+=8;
          }
        }
        yPosition += 2;
        for (const opt of mcqOptions) {
          if (!opt) continue;
          if (yPosition > A4_HEIGHT - FOOTER_HEIGHT - 15) { addNewPage(); drawPageHeader(); }
          const letter = String(opt.label).trim().replace(/[^A-E]/gi, '').toUpperCase();
          const optText = String(opt.text);
          if (!letter || !optText.trim()) continue;

          doc.setFont("helvetica", "bold"); doc.setFontSize(10); setColor(COLORS.primary);
          doc.text(`${letter})`, textIndent + 3, yPosition);

          doc.setFont("helvetica", "normal");
          yPosition = renderQuestionLines(optText, textIndent + 12, yPosition, baseTextWidth - 18) + 4;
        }
        yPosition += 2;
        if(isOcrAlevelMcq && getRemainingSpace()<20){addNewPage();drawPageHeader();}
        const answerEnd=drawAnswerBox(textIndent, yPosition, CONTENT_WIDTH - 10, 0, 'mcq_box', question.marks);
        yPosition = isOcrAlevelMcq ? answerEnd : yPosition + 8;
      }
      // Sub questions
      else if (question.sub_questions && question.sub_questions.length > 0) {
        for (const sub of question.sub_questions) {
          ensureSpace(40);
          doc.setFontSize(10); doc.setFont("helvetica", "bold"); setColor(COLORS.primary);
          doc.text(`(${sub.label})`, textIndent, yPosition);
          if (showMarks && sub.marks) { doc.setFont("helvetica", "normal"); setColor(COLORS.secondary); doc.text(formatSubMarks(sub.marks), A4_WIDTH - MARGIN, yPosition, { align: "right" }); }
          yPosition += 6;

          doc.setFont("helvetica", "normal");
          yPosition = renderQuestionLines(sub.text || '', textIndent + 10, yPosition, baseTextWidth - 15);
          yPosition += 4;

          if (includeWorkingSpace) {
            const aType = answerStyle || getAnswerAreaType(examData.subject, sub.marks, 'written');
            if (aType === 'dotted_lines') { yPosition = drawDottedLines(textIndent, yPosition, CONTENT_WIDTH - 15, getDottedLineCount(sub.marks), sub.marks); }
            else { const h = getAnswerBoxHeight(sub.marks); yPosition = drawAnswerBox(textIndent, yPosition, CONTENT_WIDTH - 15, h, aType, sub.marks); }
            yPosition += BIOLOGY_QUESTION_GAP;
          }
        }
      }
      else if (includeWorkingSpace && essay) {
        yPosition = drawDottedLines(textIndent, yPosition, CONTENT_WIDTH - 15, 80, question.marks);
        yPosition += BIOLOGY_QUESTION_GAP;
      }
      // Standard answer space
      else if (includeWorkingSpace && !isMCQ && !isFillInBlank) {
        const aType = answerStyle || getAnswerAreaType(examData.subject, question.marks, question.question_type);
        if (aType !== 'none' && aType !== 'mcq_box') {
          if (aType === 'dotted_lines') {
            yPosition = drawDottedLines(textIndent, yPosition, CONTENT_WIDTH - 15, getDottedLineCount(question.marks), question.marks);
          } else {
            const h = getAnswerBoxHeight(question.marks);
            yPosition = drawAnswerBox(textIndent, yPosition, CONTENT_WIDTH - 15, h, aType, question.marks);
          }
          yPosition += BIOLOGY_QUESTION_GAP;
        }
      }
    }

    // Total for question
    if (group.questions.length > 1) {
      ensureSpace(15);
      yPosition += 3;
      doc.setFontSize(9); doc.setFont("helvetica", "italic"); setColor(COLORS.secondary);
      doc.text(`(Total for Question ${group.mainNumber} = ${formatParentMarks(group.totalMarks)})`, A4_WIDTH / 2, yPosition, { align: "center" });
      yPosition += 8;
    }
  };

  // ============= Answer Key =============
  const drawAnswerKey = () => {
    addNewPage(); drawPageHeader();

    doc.setFontSize(14); doc.setFont("helvetica", "bold");
    doc.setTextColor(COLORS.answerKeyRed[0], COLORS.answerKeyRed[1], COLORS.answerKeyRed[2]);
    doc.text("ANSWER KEY", A4_WIDTH / 2, yPosition, { align: "center" });
    yPosition += 8;

    setColor(COLORS.separator, "draw"); doc.setLineWidth(0.5);
    doc.line(MARGIN, yPosition, A4_WIDTH - MARGIN, yPosition);
    yPosition += 10;

    doc.setFontSize(10); doc.setFont("helvetica", "normal");

    for (const question of sortQuestions(examData.questions)) {
      if (question.response_definition) {
        if (!question.response_key) continue; // Server release permission still applies.
        ensureSpace(20);
        doc.setFont('helvetica','bold'); doc.setFontSize(10); setColor(COLORS.primary);
        doc.text(`${question.question_number}.`,MARGIN,yPosition);
        doc.setFont('helvetica','normal');
        for (const line of responseKeyLines(question.response_definition,question.response_key)) {
          yPosition=renderQuestionLines(line,MARGIN+15,yPosition,CONTENT_WIDTH-20)+3;
        }
        yPosition+=5;
        continue;
      }
      if (!question.correct_answer) continue;
      if (yPosition > A4_HEIGHT - FOOTER_HEIGHT - 15) { addNewPage(); drawPageHeader(); }

      setColor(COLORS.primary);
      doc.setFont("helvetica", "bold");
      doc.text(`${question.question_number}.`, MARGIN, yPosition);

      doc.setFont("helvetica", "normal");
      // In answer key, preserve mark codes
      const answerText = formatBiologyEssayKey(question.correct_answer);
      const paragraphs = readBiologyEssay(question).essay ? answerText.split(/\n+/) : [answerText];
      for (const paragraph of paragraphs) {
        if (!paragraph.trim()) continue;
        yPosition = renderQuestionLines(paragraph, MARGIN + 15, yPosition, CONTENT_WIDTH - 20) + 2;
      }
      yPosition += 2;
    }
  };

  // ============= GENERATE PDF =============
  // Page 1: Cover
  drawCoverPage();
  drawResourceInsert();

  // Question pages
  const subjectType = getSubjectType(examData.subject);

  for (let i = 0; i < questionGroups.length; i++) {
    if (subjectType === 'math') {
      addNewPage(); drawPageHeader();
      await drawQuestionGroup(questionGroups[i]);
    } else {
      if (i === 0 || getRemainingSpace() < MIN_SPACE_FOR_QUESTION) {
        addNewPage(); drawPageHeader();
      }
      await drawQuestionGroup(questionGroups[i]);
      yPosition += subjectType === 'biology' ? BIOLOGY_SECTION_GAP : QUESTION_SPACING;
    }
  }

  if (includeAnswerKey) drawAnswerKey();

  addPageNumbers();

  return doc;
}

// ============= Preview Helper =============
export async function generateExamPDFPreview(examData: ExamData, options: PDFOptions = {}): Promise<string> {
  const doc = await generateExamPDF(examData, options);
  return doc.output('datauristring');
}

// ============= Download Helper =============
export function downloadPDF(doc: jsPDF, filename: string): void {
  doc.save(filename);
}

// ============= Open in New Tab =============
export function openPDFInNewTab(doc: jsPDF): void {
  const pdfBlob = doc.output('blob');
  const url = URL.createObjectURL(pdfBlob);
  window.open(url, '_blank');
}

// ============= Direct download from ExamData =============
export async function downloadExamPDF(examData: ExamData, filename: string, options: PDFOptions = {}): Promise<void> {
  const doc = await generateExamPDF(examData, options);
  doc.save(filename);
}
