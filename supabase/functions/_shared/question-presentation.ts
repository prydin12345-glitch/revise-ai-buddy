/** Shared by the original request, smaller batches, and existing repair paths. */
export const questionPresentation = [
  'For programming in ANY language, put literal code on its own lines inside a fenced block (three backticks plus optional language, newline, code, newline, three backticks). JSON-escape each line break as \\n. Keep indentation, blank lines, operators and identifiers exactly. Prose and LaTeX rules never apply inside code.',
  'Check the whole paper for giveaways. Never print a private result or solution to another question or subpart in a stem, option, diagram, label, caption, table, extract or shared resource. Provide the inputs needed to solve each task.',
  'For linked parts refer to the student’s result by part number. Keep intentional show-that/proof targets and explicitly required follow-through values. If an exact value must be supplied, design the earlier task to establish it with reasoning, or explicitly label an authorised fallback. Preserve data needed by later parts and recheck all dependent keys.',
].join('\n');
