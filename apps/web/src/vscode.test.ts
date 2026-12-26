import { expect, it } from "vitest";
import { vscodeUrl } from "./vscode";

it("preserves path separators and encodes filename characters in VS Code links", () => {
  expect(vscodeUrl("/home/notes", "中文 A#1%.md"))
    .toBe("vscode://file/home/notes/%E4%B8%AD%E6%96%87%20A%231%25.md");
  expect(vscodeUrl("C:\\My Notes\\", "docs/one.md"))
    .toBe("vscode://file/C:/My%20Notes/docs/one.md");
  expect(vscodeUrl("C:\\", "", true)).toBe("vscode://file/C:/");
  expect(vscodeUrl("/home/notes", "docs", true)).toBe("vscode://file/home/notes/docs/");
});
