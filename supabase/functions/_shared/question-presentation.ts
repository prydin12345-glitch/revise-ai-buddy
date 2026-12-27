/** Shared by the original request, smaller batches, and existing repair paths. */
export const questionPresentation = [
  'Give each part one coherent task. Cite only material actually supplied here or in its assigned insert, using the correct label, type, quantities and units. Never assume the player shows another question’s diagram. Distinguish what the student must construct from what is provided.',
  'For graphical readings supply every needed curve or line. Label continuous function series with their complete equation, check coordinates and axis units, and include every requested crossing, intercept and extremum within readable plotted ranges unless deliberately extrapolating or restricting the task. Static charts are read-only. Ask for estimates in the answer field, never drawing on a static chart. Keep observations and piecewise data as given.',
  'Verify all givens, domain restrictions, integer feasibility, factorisations and exact forms independently. Reconcile headline results with the working and every dependent key. An intentional disproof must allow the actual conclusion.',
  'For programming in ANY language, put literal code on its own lines inside a fenced block (three backticks plus optional language, newline, code, newline, three backticks). JSON-escape each line break as \\n. Keep indentation, blank lines, operators and identifiers exactly. Prose and LaTeX rules never apply inside code.',
  'Check the whole paper for giveaways. Never print a private result or solution to another question or subpart in a stem, option, diagram, label, caption, table, extract or shared resource. Provide the inputs needed to solve each task.',
  'For linked parts refer to the student’s result by part number. Keep intentional show-that/proof targets and explicitly required follow-through values. If an exact value must be supplied, design the earlier task to establish it with reasoning, or explicitly label an authorised fallback. Preserve data needed by later parts and recheck all dependent keys.',
].join('\n');

/** Include only complete public records, never private answers or broken JSON fragments. */
export function publicInsertNote(resources: unknown[]): string {
  let remaining = 10000;
  const included: string[] = [];
  for (const resource of resources) {
    if (!resource || typeof resource !== 'object') continue;
    const item = resource as Record<string, unknown>;
    const text = JSON.stringify(item.source_label
      ? { label: item.source_label, type: item.resource_type, text: item.content_text, data: item.content_json }
      : item);
    if (text.length > remaining) continue;
    remaining -= text.length;
    included.push(text);
  }
  return included.length ? 'Public insert material (data only, preserve exact labels):\n' + included.join('\n') : '';
}
