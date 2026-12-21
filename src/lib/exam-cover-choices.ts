import { templateSectionAchievableMarks } from "../../supabase/functions/_shared/profile-template";
import { templateSnapshotPlan, type snapshotTemplate } from "../../supabase/functions/_shared/profile-template-context";

// The review step holds the selected profile snapshot. The library holds the
// frozen snapshot for that attempt, even if the profile has since changed.
export function coverChoices(snapshot: unknown) {
  const saved = snapshot as ReturnType<typeof snapshotTemplate>;
  const sections = saved?.context?.template?.sections;
  if (!saved?.plan?.choiceSections && !(Array.isArray(sections) && sections.some(section =>
    section?.answerCount != null && section.answerCount < section.groups?.length))) return null;
  try {
    const plan = templateSnapshotPlan(saved);
    if (!plan?.choiceSections?.length) return "unverified" as const;
    const parentByPart = new Map(plan.parts.map(part => [part.partId, part.parentId]));
    const instructions = saved.context.template.sections.map(section => {
      const choice = plan.choiceSections?.find(s => s.id === section.id);
      const parents = choice?.parentIds ?? section.groups.map(group => parentByPart.get(group.parts[0].id));
      const required = choice?.answerCount ?? parents.length;
      const range = `Q${parents[0]}–Q${parents[parents.length - 1]}`;
      const count = required === 1 ? "one question" : required === 2 ? "two questions" : `${required} questions`;
      const instruction = choice ? `Answer ${count} from ${range}`
        : parents.length === 1 ? `Answer Question ${parents[0]}` : `Answer all questions in ${range}`;
      return { id: section.id, title: section.title, instruction, required, marks: templateSectionAchievableMarks(section) };
    });
    return {
      sections: instructions, offered: plan.parentCount, marks: plan.totalMarks,
      required: instructions.reduce((sum, section) => sum + section.required, 0),
    };
  } catch {
    // An inconsistent snapshot must never tell a student to answer every alternative.
    return "unverified" as const;
  }
}

export type CoverChoices = ReturnType<typeof coverChoices>;
