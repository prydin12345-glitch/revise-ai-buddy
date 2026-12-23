export interface LanguageResult {
  raw_score: number;
  weighted_score: number;
  language_score: number;
  language_marks: number;
  language?: string;
  feedback: string;
}

export function PaperLanguageResult({result, total}: {result: LanguageResult; total: number}) {
  const language = result.language?.toLowerCase().split("-")[0];
  const [weighting, criterion] = language === "fr"
    ? ["Pondération Examly · Exercices", "Maîtrise de la langue"]
    : language === "es"
      ? ["Ponderación de Examly · Ejercicios", "Calidad lingüística"]
      : ["Examly practice weighting · Exercises", "Language quality"];
  return (
    <div className="mt-3 space-y-1 break-words text-sm" lang={result.language}>
      <p>{weighting} {result.raw_score}/{total} → {result.weighted_score}/{total - result.language_marks}</p>
      <p>{criterion} {result.language_score}/{result.language_marks}</p>
      <p className="text-muted-foreground">{result.feedback}</p>
    </div>
  );
}
