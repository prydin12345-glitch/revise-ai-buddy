/**
 * Exam commands are language features, independent of the country, subject
 * or awarding body. Accept only a clause-initial command with a task object
 * or a direct question with an interrogative. A bare question mark, a model
 * field named "task", or a verb mentioned inside prose is never sufficient.
 */
const commands = [
  // French infinitives and second-person plural imperatives.
  /^(?:calcul|démontr|montr|justifi|détermin|expliqu|étudi|donn|identifi|compar|trac|représent|précis|indiqu|énonc|rédig|évalu|analys|propos|établiss|complét|estim|vérifi|cherch|trouv|exprim|interprét|argument|discut|développ|factoris|examin|class)(?:er|ez)\s+/u,
  /^(?:établir|prouver|prouvez|construire|construisez|résoudre|résolvez|choisir|choisissez|définir|définissez|décrire|décrivez|écrire|écrivez|(?:en )?déduire|(?:en )?déduisez|lire|lisez|répondre|répondez)\s+/u,
  // Spanish infinitives, familiar and formal imperatives.
  /^(?:calcul|determin|explic|justific|demostr|analiz|identific|interpret|compar|represent|estudi|razon|hall|indic|seleccion|expres|argument|desarroll|evalu|dibuj|traz|plante|complet|examin|estim)(?:ar|a|e)\s+/u,
  /^(?:demuestre|demuestra|explique|justifique|indique|identifique|clasifique|analice|resolver|resuelva|resuelve|describir|describa|describe|deducir|deduzca|deduce|elegir|elija|elige|escribir|escriba|escribe|definir|defina|define|evalúe|evalúa|pruebe|prueba|responder|responda|responde)\s+/u,
];
const interrogative = /^(?:(?:quel(?:le)?s?|quels?|combien|comment|pourquoi|où|quand|qui|dans quelle mesure|lequel|laquelle|qu['’]est-ce|est-ce)|¿?(?:qué|cuál(?:es)?|cuánt[ao]s?|cómo|por qué|dónde|cuándo|quién(?:es)?|en qué medida))\s+/u;
const missingObject = /(?:^|\s)(?:que|qu['’]|la|le|l['’]|les|un|une|des|du|de|d['’]|à|au|et|en|pour|si|el|los|las|una|del|y|por|para|est|es|son|sont|se)$/u;
const incomplete = /(?:\.\.\.|…|[=+×÷<>≤≥*/^,:-])$/u;
const narrative = /\s(?:est|sont|es|son|resulta)\s+(?:un(?:e|a)?|important[e]?|nécessaire|utile|facile|difficile|fácil|difícil|necesario|útil)(?:\s|$)/u;

export function hasTranslatedInstruction(clause: string): boolean {
  const text = clause.normalize("NFC").replace(/^(?:puis|ensuite|alors|enfin|a continuación|después|luego),?\s+/u, "");
  const opener = commands.map(pattern => text.match(pattern)?.[0]).find(Boolean)
    ?? (text.endsWith("?") ? text.match(interrogative)?.[0] : undefined);
  if (!opener) return false;
  const object = text.slice(opener.length).trim().replace(/[.?!;]$/u, "").trim();
  if (!/[\p{L}\p{N}]/u.test(object) || missingObject.test(object) ||
      incomplete.test(object.replace(/\$+$/u, "")) || /(?:\.{3}|…)$/u.test(text)) return false;
  // "Calculer une moyenne est une compétence" is a statement. Statements
  // introduced by "montrer que" instead describe the claim to be proved.
  if (!text.endsWith("?") && !/^(?:que |qu['’]|si )/u.test(object) && narrative.test(object)) return false;
  return true;
}
