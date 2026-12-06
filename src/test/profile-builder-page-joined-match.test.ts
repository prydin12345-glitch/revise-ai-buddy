import { describe, expect, it } from "vitest";
import { locationMatchesSuppliedPage } from "../../supabase/functions/_shared/profile-builder-jobs";

const pages = [
  { page: 26, text: "3.2.1 Leadership" },
  { page: 26, text: "Students should understand styles of leadership." },
  { page: 27, text: "3.2.2 Motivation" },
  { page: 45, text: "• Pricing\n• Promotion\n• Place" },
];

describe("source location page check", () => {
  it("accepts a quote spanning passages of the same page", () => {
    expect(locationMatchesSuppliedPage(pages, {
      page: 26, text: "3.2.1 Leadership Students should understand styles of leadership.",
    })).toBe(true);
  });
  it("still accepts a quote inside a single passage", () => {
    expect(locationMatchesSuppliedPage(pages, { page: 27, text: "Motivation" })).toBe(true);
  });
  it("rejects a quote joining lines that are not next to each other", () => {
    expect(locationMatchesSuppliedPage(pages, { page: 45, text: "Pricing Place" })).toBe(false);
  });
  it("rejects text spanning different pages", () => {
    expect(locationMatchesSuppliedPage(pages, {
      page: 26, text: "styles of leadership. 3.2.2 Motivation",
    })).toBe(false);
  });
});
