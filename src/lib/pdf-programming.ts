import type jsPDF from 'jspdf';
import { splitProgrammingContent } from './programming-content';
import { drawPDFNotation, measurePDFNotation, wrapPDFNotation } from './pdf-notation';

type Line = string | { code: string; continued: boolean };

function inCodeFont(doc: jsPDF, render: () => void) {
  const { fontName, fontStyle } = doc.getFont();
  doc.setFont('courier', 'normal');
  try { render(); } finally { doc.setFont(fontName, fontStyle); }
}

/** Keep code out of the word and math wrappers. Each source line, even a blank
 * one, occupies a baseline. Only overlong lines wrap, without dropping spaces. */
export function wrapPDFContent(
  doc: jsPDF, value: string, width: number,
  wrapProse = (text: string) => wrapPDFNotation(doc, text, width),
): Line[] {
  const lines: Line[] = [];
  for (const part of splitProgrammingContent(value)) {
    if (part.kind === 'text') {
      lines.push(...wrapProse(part.text));
      continue;
    }
    inCodeFont(doc, () => {
      const widths = new Map<string, number>();
      for (const source of part.text.split(/\r\n?|\n/)) {
        let code = '', used = 0, column = 0, continued = false;
        for (const symbol of source) {
          const chars = symbol === '\t' ? ' '.repeat(4 - column % 4) : symbol;
          for (const char of chars) {
            if (!widths.has(char)) widths.set(char, measurePDFNotation(doc, char));
            const advance = widths.get(char)!;
            if (code && used + advance > width) {
              lines.push({ code, continued });
              code = '';
              used = 0;
              continued = true;
            }
            code += char;
            used += advance;
            column++;
          }
        }
        lines.push({ code, continued });
      }
    });
  }
  return lines;
}

export function drawPDFLine(doc: jsPDF, line: Line, x: number, y: number, drawProse?: (text: string) => void) {
  if (typeof line === 'string') {
    if (drawProse) drawProse(line);
    else drawPDFNotation(doc, line, x, y);
    return;
  }
  // Draw a continuation mark in the gutter, never in the copyable source.
  if (line.continued) {
    doc.saveGraphicsState();
    doc.setDrawColor(135, 135, 150).setLineWidth(0.25);
    doc.line(x - 1.6, y - 2, x - 0.6, y - 1);
    doc.line(x - 1.6, y, x - 0.6, y - 1);
    doc.restoreGraphicsState();
  }
  inCodeFont(doc, () => drawPDFNotation(doc, line.code, x, y));
}
