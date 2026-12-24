// A paper criterion is a share of the existing total. It has no question ID.
// Check explicit rubric labels and allocations, never infer a criterion from
// an item's point value or a normal request to explain a subject answer.
const rubric = /\b(?:language (?:quality|proficiency|accuracy|skills?|assessment|marks?|criterion)|quality of (?:the )?(?:language|written (?:communication|expression))|(?:maitrise|qualite|correction|evaluation|respect) (?:de la |de l |du |des )?(?:langue|langage|expression ecrite|normes orthographiques)|(?:qualite|soin) de (?:la )?redaction|(?:calidad|correccion|competencia) linguistica|dominio (?:de la lengua|del idioma)|calidad de (?:la )?expresion escrita|spag)\b/;
const writing = /\b(?:language|langue|orthographe|syntaxe|grammaire|spelling|grammar|ortografia|gramatica|sintaxis|redaction|expression ecrite)\b/;
const allocation = /\b(?:(?:\d+|one|two|un|une|deux|uno|dos)\s*(?:points?|marks?|pts?|puntos?)|award|attribuer|accorder|noter sur|bareme|evaluar|otorgar)\b/;

function label(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase().replace(/[_’'‐–—-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function criterionLabel(text: string) {
  const value = label(text);
  return rubric.test(value) ||
    /^(?:(?:q|p|part|question|exercise|exercice)?\d+[a-z]? )*(?:lang|language|langue|orthographe|redaction|expression ecrite|grammaire|linguistique)(?: \d+)?$/.test(value);
}

export function duplicatesLanguageCriterion(text: string): boolean {
  return text.split(/[\n;!?]|\.\s+/u).some(line => {
    const value = label(line);
    if (!value || /\b(?:do not award|no marks for|ne pas (?:noter|attribuer)|sans points?|no se puntua)\b/.test(value))
      return false;
    return criterionLabel(value) || (writing.test(value) && allocation.test(value));
  });
}
