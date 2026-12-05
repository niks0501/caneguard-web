import { afterEach, describe, expect, it } from "vitest";
import { CASE_REVIEW_TOUR_STORAGE_KEY, hasSeenCaseReviewTour, markCaseReviewTourSeen } from "./caseReviewTour";

describe("approved case review guide persistence", () => {
  afterEach(() => localStorage.removeItem(CASE_REVIEW_TOUR_STORAGE_KEY));

  it("remembers a completed guide separately for each reviewer", () => {
    const reviewer = "00000000-0000-4000-8000-000000000001";
    const colleague = "00000000-0000-4000-8000-000000000002";
    expect(hasSeenCaseReviewTour(reviewer)).toBe(false);
    markCaseReviewTourSeen(reviewer);
    expect(hasSeenCaseReviewTour(reviewer)).toBe(true);
    expect(hasSeenCaseReviewTour(colleague)).toBe(false);
    markCaseReviewTourSeen(colleague);
    expect(hasSeenCaseReviewTour(reviewer)).toBe(true);
  });

  it("treats corrupt or unavailable browser storage as a first visit", () => {
    const reviewer = "00000000-0000-4000-8000-000000000001";
    localStorage.setItem(CASE_REVIEW_TOUR_STORAGE_KEY, "{invalid");
    expect(hasSeenCaseReviewTour(reviewer)).toBe(false);
    expect(hasSeenCaseReviewTour(reviewer, null)).toBe(false);
    expect(() => markCaseReviewTourSeen(reviewer, null)).not.toThrow();
  });
});
