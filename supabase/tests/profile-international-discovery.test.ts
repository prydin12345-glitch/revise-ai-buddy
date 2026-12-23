// @vitest-environment node
import {describe, it, expect} from "vitest";
import facts from "./fixtures/international/written-maths.json";
import {discoverSourceAssessments} from "../functions/_shared/profile-assessment-discovery";
import {indexDocumentPages} from "../functions/_shared/profile-document-index";
import {curriculumHeadings, curriculumSourceRole} from "../functions/_shared/profile-curriculum-source";
import {literalAssessmentHeading} from "../functions/_shared/profile-source-headings";

const programme = Array.from({length: 21}, (_,i) => (facts.programme as Record<string,string>)[String(i+1)] ?? "");
const selection = {subject: "Mathématiques", qualification: "Baccalauréat général (Terminale)", component: "I. Épreuve écrite"};
const [written, oral] = facts.notice.split("\nII. ");
const printed = (pages:string[]) => ({id:"upload-1", checksum:"a".repeat(64), pages});

describe("literal international assessment discovery", () => {
  it("isolates both timed assessments on the same physical page including the last grading lines",async () => {
    const source=printed([facts.notice]);
    const discovered=await discoverSourceAssessments([source],selection);
    expect(discovered.candidates.map(c=>c.label)).toEqual([selection.component, "II. Épreuve orale de contrôle (second groupe)"]);
    for (const [i,c] of discovered.candidates.entries()) {
      expect(c.references[0]).toMatchObject({page:1, quote:c.label});
      const result=indexDocumentPages(source.pages,{...selection,component:c.label});
      expect(result.coverage.complete).toBe(true);
      expect(result.chunks.flatMap(c=>c.pages.map(p=>p.text)).join("\n").trim()).toEqual(i ? "II. "+oral : written);
    }
  });
  it("recognises numbered titles next to duration without needing a known title vocabulary", async () => {
    const source=printed(["1. Erste Klausur\n90 min\n2. Zweite Klausur\n20 min"]);
    const found=await discoverSourceAssessments([source]);
    expect(found.candidates.map(c=>c.label)).toEqual(["1. Erste Klausur","2. Zweite Klausur"]);
  });
  it("returns only an unambiguous original full heading, never fragments or a metadata value",()=>{
    expect(literalAssessmentHeading([facts.notice],"epreuve ecrite")).toBe(selection.component);
    expect(literalAssessmentHeading([facts.notice],"Épreuve orale")).toBeUndefined();
    expect(literalAssessmentHeading([facts.notice],"Durée : 4 heures")).toBeUndefined();
    expect(literalAssessmentHeading([facts.notice],"Structure")).toBeUndefined();
    expect(literalAssessmentHeading([facts.notice,"II. Épreuve écrite"],"épreuve écrite")).toBeUndefined();
    expect(literalAssessmentHeading(["I. Épreuve écrite"],"épreuve écrite")).toBe("I. Épreuve écrite");
    expect(literalAssessmentHeading(["試験科目"],"試験科目")).toBe("試験科目");
  });
});

describe("a separate programme",()=>{
  it("uses the class named in both sources when the chosen qualification omits the year",()=>{
    const identity = {...selection, qualification:"Baccalauréat général", stage:"Secondary"};
    expect(curriculumSourceRole(programme, written, identity)).toBe("curriculum");
    // The notice mentions the previous year as prerequisite knowledge only.
    const earlier = programme.map(page => page.replaceAll("terminale", "première"));
    expect(curriculumSourceRole(earlier, written, identity)).toBe("conflict");
    const incidental = written.replaceAll("mathématiques", "physique") + "\nLes mathématiques sont utiles.";
    expect(curriculumSourceRole(programme, incidental, identity)).toBe("conflict");
  });
  it("cannot link on a generic degree name or a course code mentioned outside the curriculum reference",()=>{
    const identity = {subject:"Biology", qualification:"Bachelor degree", component:"Final", course:"BIO101"};
    const pages = ["BIO101 Bachelor Biology syllabus"];
    expect(curriculumSourceRole(pages, "The exam covers the Bachelor Biology syllabus.", identity)).toBe("conflict");
    expect(curriculumSourceRole(pages, "The exam covers the BIO102 Biology syllabus. BIO101 is a prerequisite.", identity)).toBe("conflict");
    expect(curriculumSourceRole(["Grade 12 BIO101 Biology syllabus"], "Grade 12 BIO102 Biology syllabus.", identity)).toBe("conflict");
    expect(curriculumSourceRole(pages, "The exam covers the BIO101 Biology syllabus.", identity)).toBe("curriculum");
    expect(curriculumSourceRole(pages, "The exam does not cover the BIO101 Biology syllabus.", identity)).toBe("conflict");
  });
  it("never compresses a programme to a partial set of chapters",()=>{
    const pages = programme.map((text, i) => ({page:i+1,text}));
    expect(curriculumHeadings(pages.filter(p=>p.page!==9))).toEqual([]);
    expect(curriculumHeadings([{page:1,text:"One\nTwo"}, {page:2,text:"One\nTwo"}])).toEqual([]);
  });
  it("retrieves a bounded set of complete chapter headings with physical pages from a long source",()=>{
    expect(curriculumSourceRole(programme,written,selection)).toBe("curriculum");
    const large=programme.map(p=>p||"Texte du cours. ".repeat(200));
    const result=indexDocumentPages(large,{...selection,curriculumOnly:true});
    expect(result.coverage.complete).toBe(true);
    expect(result.selectedPages).toEqual([1,5,9,16,20]);
    const snippets=result.chunks.flatMap(c=>c.pages);
    expect(curriculumHeadings(snippets)).toEqual(facts.topics.map((text,i)=>({text,page:[5,9,16,20,20][i]})));
    expect(snippets.every(s=>programme[s.page-1].includes(s.text))).toBe(true);
  });
  it("requires the selected subject and an independently matching course or level, and refuses exclusions",()=>{
    expect(curriculumSourceRole(programme,written.replaceAll("terminale","première"),selection)).toBe("conflict");
    expect(curriculumSourceRole(programme,written.replaceAll("mathématiques","physique"),selection)).toBe("conflict");
    expect(curriculumSourceRole(programme,written+" sauf les probabilités",selection)).toBe("conflict");
    expect(curriculumSourceRole(programme,written,{...selection,subject:"Mathematics"})).toBe("curriculum");
    expect(curriculumSourceRole(programme,written,{...selection,subject:"Statistics"})).toBe("conflict");
    expect(curriculumSourceRole(programme,written,{...selection,subject:"Physique"})).toBe("conflict");
  });
});
