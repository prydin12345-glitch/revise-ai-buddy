import { COURSE_CAPABILITIES, getCourseOptions } from "./assessment-tier.ts";
import { ASSESSMENT_METADATA_COURSES, assessmentMetadataCourses } from "./profile-assessment-options.ts";
import type { TemplateIdentity } from "./profile-template.ts";

/** Course-level provenance, not a fabricated quote from an uploaded document. */
export interface CatalogueTierFact {
  version: 1;
  field: "tier";
  source: "assessment_catalogue";
  courseId: string;
  value: "not_tiered";
}

const key = (value: string) => value.trim().toLowerCase();

// Ofqual's rule applies to reformed AS and A levels in England.
// https://www.gov.uk/government/news/publication-of-gcse-and-a-level-assessment-arrangements-for-2017
// Only domestic specification codes can identify a course under this rule.
const recognisedGceBoards = [
  { names: ["aqa"], id: "aqa", aLevel: /^7\d{3}$/, asLevel: /^7\d{3}$/ },
  { names: ["pearson edexcel", "edexcel"], id: "pearson_edexcel", aLevel: /^9[a-z]{2}\d$/, asLevel: /^8[a-z]{2}\d$/ },
  { names: ["ocr", "cambridge ocr"], id: "ocr", aLevel: /^h[45]\d{2}$/, asLevel: /^h[01]\d{2}$/ },
  { names: ["eduqas", "wjec eduqas"], id: "eduqas", aLevel: /^a\d{3}qs$/, asLevel: /^b\d{3}qs$/ },
];
const cataloguedCourseCodes = new Set([
  ...ASSESSMENT_METADATA_COURSES.map(course => course.courseCode),
  ...COURSE_CAPABILITIES.flatMap(course => course.specificationCode ?? []),
].map(key));

function regulatedGceTier(identity: TemplateIdentity): CatalogueTierFact | null {
  const board = recognisedGceBoards.find(({ names }) => names.includes(key(identity.organisation)));
  const qualification = key(identity.qualification).replace(/[\s\u2010-\u2015-]+/g, "");
  const courseCode = key(identity.course);
  const level = /^(?:alevel|advancedlevel)$/.test(qualification) ? "alevel"
    : /^(?:as|aslevel)$/.test(qualification) ? "as" : null;
  const codePattern = level === "alevel" ? board?.aLevel : level === "as" ? board?.asLevel : null;
  if (!board || !codePattern?.test(courseCode) ||
      !["england", "gb", "uk", "united kingdom"].includes(key(identity.educationSystem)))
    return null;

  // The fallback cannot supersede a different known course, subject or board.
  if (cataloguedCourseCodes.has(courseCode)) return null;
  return {
    version: 1,
    field: "tier",
    source: "assessment_catalogue",
    courseId: `ofqual_gce_${board.id}_${level}_${courseCode}`,
    value: "not_tiered",
  };
}

/** Explicit course records take priority over the English GCE tier rule. */
export function resolveCatalogueTier(
  identity: TemplateIdentity,
): CatalogueTierFact | null {
  if (identity.stage !== "Secondary" || !["GB", "UK", "United Kingdom"].includes(identity.country)) return null;
  const metadataOptions = assessmentMetadataCourses(identity);
  const metadata = metadataOptions.find((course) =>
    [course.id, course.courseCode].some(
      (value) => key(value) === key(identity.course),
    ),
  );
  // These reviewed metadata records identify A-level courses, but do not
  // provide or approve an assessment blueprint.
  if (metadata?.tier === "not_tiered")
    return {
      version: 1,
      field: "tier",
      source: "assessment_catalogue",
      courseId: metadata.id,
      value: "not_tiered",
    };
  const courseOptions = getCourseOptions({
    subject: identity.subject,
    examBoard: identity.organisation,
    educationalTier: identity.qualification,
  });
  const course = courseOptions.find(
    (course) =>
      course.tierMode === "untiered" &&
      course.tiers.length === 1 &&
      course.tiers[0] === "not_tiered" &&
      course.curriculum?.qualification === identity.qualification &&
      [course.id, course.specificationCode].some(
        (value) => value && key(value) === key(identity.course),
      ),
  );
  return course
    ? {
        version: 1,
        field: "tier",
        source: "assessment_catalogue",
        courseId: course.id,
        value: "not_tiered",
      }
    : metadataOptions.length || courseOptions.length
      ? null
      : regulatedGceTier(identity);
}
