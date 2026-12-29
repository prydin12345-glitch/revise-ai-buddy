/** The default numeric columns on a name-only profile do not define a paper.
 * An older reviewed layout may already carry its scope in its own blueprint. */
export function profileNeedsSetup(profile?: {
  topics?: unknown;
  profile_template?: unknown;
  paper_blueprint?: unknown;
} | null) {
  return !!profile && Array.isArray(profile.topics) &&
    !profile.topics.some(topic => typeof topic === "string" && topic.trim()) &&
    !profile.profile_template && !profile.paper_blueprint;
}

export const unfinishedProfileMessage = "Not finished. Add topics or a paper layout to this exam profile before using it.";
