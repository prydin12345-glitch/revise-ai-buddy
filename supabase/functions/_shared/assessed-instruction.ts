/**
 * Language features are shared across curricula and subjects. Match a command
 * only at the start of a clause, and require an object even for paired verbs.
 */
const commands = [
  // French infinitives and second-person plural imperatives.
  { conjunction: /^(?:et|puis)\s+/u, verbs: [
    /^(?:calcul|démontr|montr|justifi|détermin|expliqu|étudi|donn|identifi|compar|trac|représent|précis|indiqu|énonc|rédig|évalu|analys|propos|établiss|complét|estim|vérifi|cherch|trouv|exprim|interprét|argument|discut|développ|factoris|examin|class|recopi|conjectur|dress|dériv|intégr|rationalis|simplifi|coch|sélectionn|entour)(?:er|ez)$/u,
    /^(?:établir|prouver|prouvez|construire|construisez|résoudre|résolvez|choisir|choisissez|définir|définissez|décrire|décrivez|écrire|écrivez|déduire|déduisez|lire|lisez|répondre|répondez)$/u,
  ] },
  // Spanish infinitives, familiar and formal imperatives.
  { conjunction: /^y\s+/u, verbs: [
    /^(?:calcul|determin|explic|justific|demostr|analiz|identific|interpret|compar|represent|estudi|razon|hall|indic|seleccion|expres|argument|desarroll|evalu|dibuj|traz|plante|complet|examin|estim|deriv|integr|racionaliz|copi|conjetur|elabor|señal)(?:ar|a|e)$/u,
    /^(?:demuestre|demuestra|explique|justifique|indique|identifique|clasifique|analice|resolver|resuelva|resuelve|describir|describa|describe|deducir|deduzca|deduce|elegir|elija|elige|escribir|escriba|escribe|definir|defina|define|evalúe|evalúa|pruebe|prueba|responder|responda|responde|simplificar|simplifica|simplifique|marcar|marca|marque)$/u,
  ] },
  { conjunction: /^(?:and|then)\s+/u, verbs: [/^(?:simplify|conjecture|copy|complete|express|expand|differentiate|integrate|substitute|verify|rearrange|rationalise|rationalize|derive|rewrite|trace|translate|illustrate|outline|construct|calculate|explain|analyse|analyze|discuss)$/u] },
];
const interrogative = /^(?:(?:quel(?:le)?s?|combien|comment|pourquoi|où|quand|qui|dans quelle mesure|lequel|laquelle|qu['’]est-ce|est-ce)|¿?(?:qué|cuál(?:es)?|cuánt[ao]s?|cómo|por qué|dónde|cuándo|quién(?:es)?|en qué medida))\s+/u;
const missingObject = /(?:^|\s)(?:que|qu['’]|la|le|l['’]|les|un|une|des|du|de|d['’]|à|au|et|puis|en|pour|si|el|los|las|una|del|y|por|para|est|es|son|sont|se|the|and|of|is|are)$/u;
const incomplete = /(?:\.\.\.|…|[=+×÷<>≤≥*/^,:-])$/u;
const narrative = /(?:^|\s)(?:(?:est|sont|es|son|resulta|is|are)\s+(?:un(?:e|a)?|a|an|important[e]?|nécessaire|utile|facile|difficile|fácil|difícil|necesario|útil|impossible|possible|imposible|posible)|permet de|sert à|consiste à|permite|consiste en|helps|means)(?=\s|[.!?;,:]|$)/u;

function completeObject(body: string): boolean {
  const object = body.replace(/[.?!;]$/u, "").trim().replace(/(?:\$+|\\[)\]])$/u, "").trim();
  return /[\p{L}\p{N}]/u.test(object) && !missingObject.test(object) &&
    !incomplete.test(object) && !body.endsWith("...");
}

export function hasTranslatedInstruction(clause: string): boolean {
  const text = clause.normalize("NFC")
    .replace(/^(?:puis|ensuite|alors|enfin|a continuación|después|luego),?\s+/u, "")
    .replace(/^en (?=dédui(?:re|sez)\b)/u, "");
  const question = text.endsWith("?") && text.match(interrogative);
  if (question) return completeObject(text.slice(question[0].length));

  const command = text.match(/^(\p{L}+)\s+(.+)$/u);
  if (!command || /^(?:copy of|express (?:delivery|trains?|services?))\b/u.test(text)) return false;
  return commands.some(({ verbs, conjunction }) => {
    if (!verbs.some(pattern => pattern.test(command[1]))) return false;
    let object = command[2];
    // Require a second verb and a target in "Recopier et compléter ..." or
    // "Copie y complete ...". In "Déterminer y en fonction de x", y is a variable.
    const join = object.match(conjunction);
    if (join) {
      const pair = object.slice(join[0].length).match(/^(\p{L}+)\s+(.+)$/u);
      if (!pair || !verbs.some(pattern => pattern.test(pair[1]))) return false;
      object = pair[2];
    }
    if (!completeObject(object)) return false;
    // A claim introduced by "montrer que" can itself be a statement.
    return /^(?:que |qu['’]|si |that |whether )/u.test(object) || !narrative.test(object);
  });
}

const binaryLabel = /^(?:vrai ou faux|¿?verdadero o falso|true or false)\s*([:?])\s*(.*)$/u;

function completeStatement(statement: string): boolean {
  if (!completeObject(statement)) return false;
  // A mathematical relation must have operands on both sides. In prose,
  // reject stock labels and fragments in place of the promised statement.
  const relation = statement.match(/^(.*?)[=<>≤≥≠](.*)$/u);
  if (relation) return relation.slice(1).every(side => /[\p{L}\p{N}]/u.test(side));
  if (/^(?:(?:la |the |el )?(?:proposition|affirmation|énoncé|afirmación|enunciado|statement|question|pregunta)\s+(?:de |suivante?|siguiente)|the following (?:statement|question)\b)/u.test(statement)) return false;
  return (statement.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 3;
}

const sentenceBoundary = /(?<=[.!?])\s+|[\r\n]+/u;

/** For a split binary item the task may be just the question and the
 * proposition may be in the immediately preceding displayed context. */
export function hasContextualBinaryTask(task: string, context?: string | null): boolean {
  if (!context) return false;
  const label = task.normalize("NFC").trim().toLowerCase().match(binaryLabel);
  if (!label || label[1] !== "?" || label[2]) return false;
  const last = context.normalize("NFC").trim().toLowerCase().split(sentenceBoundary).at(-1);
  return !!last && completeStatement(last);
}

/** Check labels before normal clause splitting separates them from their target.
 * A bare true/false label or a heading alone cannot supply the proposition. */
export function hasDelimitedInstruction(text: string): boolean {
  if (!/[:?]/u.test(text)) return false;
  const sentences = text.normalize("NFC").split(sentenceBoundary);
  return sentences.some((sentence, i) => {
    const label = sentence.match(binaryLabel);
    if (label) {
      const statement = label[2] || sentences[i + 1] || (label[1] === "?" && sentences[i - 1]);
      return !!statement && completeStatement(statement);
    }
    const command = sentence.match(/^(\p{L}+(?:\s+(?:et|puis|y|and|then)\s+\p{L}+)?)\s*:\s*(.*)$/u);
    if (!command) return false;
    const object = command[2] || sentences[i + 1];
    return !!object && hasTranslatedInstruction(command[1] + " " + object);
  });
}
