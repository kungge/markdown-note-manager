import { describe, expect, it } from "vitest";
import { directoryOptions, fileTypeOptions, modifiedAfterFor } from "./SearchFilterBar";
import type { DocumentSummary } from "./types";

function document(path: string): DocumentSummary {
  return { path, title: path, size: 1, modifiedAt: "2026-01-01T00:00:00.000Z", headings: [], tags: [] };
}

describe("search filter helpers", () => {
  it("builds nested directory and file type options from indexed documents", () => {
    const documents = [document("README.md"), document("notes/daily/today.md"), document("notes/guide.markdown")];

    expect(directoryOptions(documents)).toEqual(["notes", "notes/daily"]);
    expect(fileTypeOptions(documents)).toEqual([".markdown", ".md"]);
  });

  it("converts relative modification windows to an ISO cutoff", () => {
    const now = Date.parse("2026-10-26T12:00:00.000Z");
    expect(modifiedAfterFor("day", now)).toBe("2026-10-25T12:00:00.000Z");
    expect(modifiedAfterFor("week", now)).toBe("2026-10-19T12:00:00.000Z");
    expect(modifiedAfterFor("", now)).toBe("");
  });
});
