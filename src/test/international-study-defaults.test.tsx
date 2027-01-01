import "./qa-launch";
import { AIProfileReview } from "@/components/profiles/AIProfileReview";
import { templateFixture } from "../../supabase/tests/profile-builder-fixtures";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import ProfileSetupStep from "@/components/onboarding/ProfileSetupStep";
import { PersonalizationSection } from "@/components/settings/sections/PersonalizationSection";
import { countryId, countryOptions, curriculumId, normaliseLanguageTag } from "@/lib/curriculum-options";
import { getRegionBoards } from "@/lib/board-level-mapping";
import { detectRegionKey } from "@/lib/educational-levels";
import { resolveScaleId } from "@/lib/grade-scales";
import {
  changeStudyDefaults, CUSTOM, NO_AUTHORITY, residenceValue, studyDefaults,
  studyPreferenceValues, validStudyDefaults,
} from "@/lib/study-defaults";
import { builderInitialIdentity } from "@/lib/profile-builder-resolution";

const db = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>>,
  write: vi.fn(),rpc:vi.fn(),subjects:[] as any[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc:db.rpc,
    auth: { getUser: async () => ({ data: { user: { id: "local-student" } } }) },
    from: (table: string) => ({
      select: () => ({ eq: () => ({
        maybeSingle: async () => ({ data: db.rows[table] ?? null }),
        order: async () => ({ data: db.subjects }),
      }) }),
      upsert: async (values: Record<string, unknown>) => {
        db.write(table, values);
        db.rows[table] = values;
        return { error: null };
      },
    }),
  },
}));

afterEach(() => {
  cleanup();
  db.rows = {};
  db.subjects=[];db.rpc.mockReset();vi.restoreAllMocks();
  db.write.mockClear();
});

it("matches complete country identifiers and legacy labels only", () => {
  expect(countryOptions).toHaveLength(249);
  for (const { id, label } of countryOptions) {
    expect(countryId(id)).toBe(id);
    expect(countryId(label)).toBe(id);
  }
  expect(countryId("España")).toBe("ES");
  expect(countryId("UK")).toBe("GB");
  expect(countryId("USA")).toBe("US");
  expect(curriculumId("International / IB")).toBe("IB");
  for (const name of ["Spain", "Argentina", "China", "Indonesia", "Ukraine", "Russia",
    "Austria", "Mauritius", "France", "Belgium", "International", "International college"]) {
    expect(getRegionBoards(name).map(board => board.id)).toEqual(["cie","ib","other"]);
    expect(detectRegionKey(name)).toBeNull();
    expect(resolveScaleId("level3", name)).toBe("percentage");
  }
  expect(getRegionBoards("Australia").map(board => board.id)).not.toContain("college_board");
  expect(getRegionBoards("IN").map(board => board.id)).toContain("cbse");
  expect(getRegionBoards("US").map(board => board.id)).toContain("college_board");
  expect(resolveScaleId("level3_ap", "US")).toBe("percentage");
  expect(resolveScaleId("level3", null)).toBe("percentage");
  expect(resolveScaleId(null, "GB")).toBe("percentage");
  const noRegion = builderInitialIdentity({ subject: "Mathematics", level: "level3" });
  expect(noRegion.country).toBe("");
  expect(noRegion.qualification).not.toBe("A-level");
  expect(builderInitialIdentity({ subject: "Mathematics", board: "AQA", level: "level3" }))
    .toMatchObject({ country: "GB", qualification: "A-level" });
  expect(resolveScaleId("level3_a_level", "GB")).toBe("alevel_a_e");
  expect(resolveScaleId("level2_gcse", "UK")).toBe("gcse_9_1");
});

it("clears incompatible defaults and preserves independent custom labels and language", () => {
  const values = studyDefaults({ curriculum_region: "United Kingdom", preferred_exam_board: "AQA",
    preferred_educational_level: "level3_a_level", language: "fr-ca" }, "Spain");
  const abroad = changeStudyDefaults(values, { residence: "GB" });
  expect(abroad).toMatchObject({ board: "aqa", level: "level3_a_level", region: "GB" });
  const changed = changeStudyDefaults(abroad, { region: "FR" });
  expect(changed).toMatchObject({ board: "", level: "", language: "fr-ca" });
  expect(validStudyDefaults(changed, true)).toBe(false);
  const local = { ...changed, region: CUSTOM, customRegion: "École indépendante",
    board: NO_AUTHORITY, level: CUSTOM, customLevel: "Diplôme local" };
  expect(validStudyDefaults(local, true)).toBe(true);
  expect(studyPreferenceValues(local)).toEqual({ curriculum_region: "École indépendante",
    preferred_exam_board: null, preferred_educational_level: "Diplôme local", language: "fr-CA" });
  expect(residenceValue(local)).toBe("GB");
  expect(normaliseLanguageTag("fr-u-nu-latn")).toBe("");
  expect(normaliseLanguageTag("not a tag")).toBe("");
  expect(normaliseLanguageTag("zh-hant")).toBe("zh-Hant");
  expect(changeStudyDefaults(local, { region: "US" })).toMatchObject({ level: "", customLevel: "" });
});

it("saves a UK resident’s French profile defaults, then changes them in Settings without updating existing subjects or exams", async () => {
  const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const complete = vi.fn();
  const setup = render(<ProfileSetupStep onComplete={complete} />);
  change("Country of residence", "GB");
  change("Curriculum country or system", "FR");
  change("Exam authority or institution", CUSTOM);
  change("Custom exam authority or institution", "Ministère de l’Éducation nationale");
  change("Qualification or level", CUSTOM);
  change("Custom qualification or level", "Baccalauréat général");
  change("Preferred exam language", "fr");
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(complete).toHaveBeenCalledOnce());
  expect(db.rows.user_profiles).toEqual({ id: "local-student", country: "GB" });
  const prefs = studyPreferenceValues(complete.mock.calls[0][0]);
  expect(db.rows.user_preferences).toEqual({ user_id: "local-student", ...prefs });
  expect(builderInitialIdentity({
    region: prefs.curriculum_region, level: prefs.preferred_educational_level,
    board: prefs.preferred_exam_board, subject: "Mathématiques", outputLanguage: prefs.language,
  })).toMatchObject({ country: "FR", qualification: "Baccalauréat général", outputLanguage: "fr",
    organisation: "Ministère de l’Éducation nationale", tier: null, course: "", component: "" });
  setup.unmount();
  db.write.mockClear();
  render(<MemoryRouter><PersonalizationSection /></MemoryRouter>);
  expect(await screen.findByLabelText("Country of residence")).toHaveValue("GB");
  expect(screen.getByLabelText("Custom qualification or level")).toHaveValue("Baccalauréat général");
  expect(screen.getByLabelText("Custom exam authority or institution")).toHaveValue("Ministère de l’Éducation nationale");
  change("Curriculum country or system", "US");
  expect(screen.getByLabelText("Qualification or level")).toHaveValue("");
  expect(screen.getByLabelText("Exam authority or institution")).toHaveValue("");
  expect(screen.getByLabelText("Preferred exam language")).toHaveValue("fr");
  change("Exam authority or institution", "college_board");
  change("Qualification or level", "level3_ap");
  fireEvent.click(screen.getByRole("button", { name: "Save study preferences" }));
  await waitFor(() => expect(db.write).toHaveBeenCalledOnce());
  expect(db.write).toHaveBeenCalledWith("user_preferences", { user_id: "local-student",
    curriculum_region: "US", preferred_exam_board: "college_board",
    preferred_educational_level: "level3_ap", language: "fr" });
});

it("shows source and exam languages separately and distinguishes declared tier inapplicability on review", () => {
  const template = templateFixture();
  template.identity = { ...template.identity, sourceLanguage: "fr", outputLanguage: "es",
    tier: null, tierApplicability: "not_applicable" };
  render(<AIProfileReview template={template} evidence={null} name="Local course"
    onNameChange={vi.fn()} onClose={vi.fn()} disabled={false} settings={null} source={null}
    canUndo={false} onUndo={vi.fn()} onRestoreTopics={vi.fn()} onRenameTopic={vi.fn()}
    onRemoveTopics={vi.fn()} onAddTopic={vi.fn()} />);
  expect(screen.getByText("Source language · French")).toBeVisible();
  expect(screen.getByText("Exam language · Spanish")).toBeVisible();
  expect(screen.getByText("Tier · Not applicable")).toBeVisible();
});

it("confirms affected subject boards before changing curriculum and preserves international and custom boards",async()=>{
  db.rows.user_preferences={curriculum_region:'GB',preferred_exam_board:'aqa',preferred_educational_level:'level3_a_level'};
  db.subjects=['aqa','ib','cie','My University'].map((exam_board,i)=>({id:String(i),subject_name:'Subject '+i,exam_board}));
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  db.rpc.mockResolvedValue({error:null});
  render(<MemoryRouter><PersonalizationSection/></MemoryRouter>);
  await screen.findByLabelText("Curriculum country or system");
  fireEvent.change(screen.getByLabelText("Curriculum country or system"),{target:{value:"FR"}});
  const save=screen.getByRole('button',{name:"Save study preferences"});
  fireEvent.click(save);
  await waitFor(()=>expect(confirm).toHaveBeenCalledOnce());
  expect(confirm.mock.calls[0][0]).toContain('Subject 0');
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.write).not.toHaveBeenCalled();
  await waitFor(()=>expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(()=>expect(db.rpc).toHaveBeenCalledWith('save_curriculum_change',{
    p_values:expect.objectContaining({curriculum_region:'FR',preferred_exam_board:null}),
    p_clear:[{id:'0',exam_board:'aqa'}],
  }));
});
