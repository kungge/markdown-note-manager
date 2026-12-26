import { mkdtemp, mkdir, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { DocumentIndex } from "./index-store.js";

const createdDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(createdDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("DocumentIndex", () => {
  it("returns highlight ranges in the original title, path, and displayed excerpt", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "note-manager-search-matches-"));
    createdDirectories.push(root);
    await writeFile(
      path.join(root, "Java[1].md"),
      `---\ntitle: "İ Java[1]"\n---\n${"前文 ".repeat(70)}\n\nJAVA[1]  和  Java[1]\n结尾`,
    );
    const index = new DocumentIndex(root, []);
    await index.rebuild();

    const [hit] = index.search("  java[1]  ");
    expect(hit.title.slice(hit.matches.title[0].start, hit.matches.title[0].end)).toBe("Java[1]");
    expect(hit.path.slice(hit.matches.path[0].start, hit.matches.path[0].end)).toBe("Java[1]");
    expect(hit.snippet.startsWith("…")).toBe(true);
    expect(hit.matches.snippet.map(({ start, end }) => hit.snippet.slice(start, end))).toEqual([
      "JAVA[1]",
      "Java[1]",
    ]);
    expect(hit.snippet).toContain("JAVA[1] 和 Java[1]");
    expect(index.search("", { fileType: ".md" })[0]?.matches).toEqual({
      title: [], path: [], snippet: [],
    });
  });

  it("maps a body match containing line breaks to the compact excerpt", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "note-manager-search-whitespace-"));
    createdDirectories.push(root);
    await writeFile(path.join(root, "note.md"), "# 无关标题\n甲\n  乙");
    const index = new DocumentIndex(root, []);
    await index.rebuild();

    const [hit] = index.search("甲\n  乙");
    const [{ start, end }] = hit.matches.snippet;
    expect(hit.snippet.slice(start, end)).toBe("甲 乙");
    expect(hit.matches.title).toEqual([]);
    expect(hit.matches.path).toEqual([]);
  });

  it("indexes Chinese content and skips hidden directories", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "note-manager-test-"));
    createdDirectories.push(root);
    await mkdir(path.join(root, "20-knowledge"));
    await mkdir(path.join(root, "60-work"));
    await mkdir(path.join(root, ".private"));
    await mkdir(path.join(root, "build"));
    await writeFile(path.join(root, "20-knowledge", "java.md"), "# Java 排障\n处理线程池问题");
    await writeFile(path.join(root, "60-work", "secret.md"), "# 内部项目\n敏感内容");
    await writeFile(path.join(root, ".private", "hidden.md"), "# 隐藏笔记");
    await writeFile(path.join(root, "build", "generated.md"), "# 构建产物");
    await writeFile(path.join(root, "cover.png"), "not an image");

    const index = new DocumentIndex(root, ["60-work"]);
    const progress: string[] = [];
    const report = await index.rebuild((status) => progress.push(status.status));

    expect(index.list()).toHaveLength(1);
    expect(index.search("线程池")[0]?.path).toBe("20-knowledge/java.md");
    expect(index.search("敏感内容")).toHaveLength(0);
    expect(report).toMatchObject({
      status: "completed",
      indexedFiles: 1,
      skippedEntries: 4,
      errorEntries: 0,
      skippedByReason: {
        "configured-hidden": 1,
        "dot-directory": 1,
        "default-ignored": 1,
        "non-markdown": 1,
      },
    });
    expect(progress[0]).toBe("scanning");
    expect(progress.at(-1)).toBe("completed");
  });

  it("respects root and nested .gitignore files plus configured glob rules", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "note-manager-ignore-test-"));
    createdDirectories.push(root);
    await mkdir(path.join(root, "drafts"));
    await mkdir(path.join(root, "nested"));
    await mkdir(path.join(root, "custom"));
    await writeFile(path.join(root, ".gitignore"), "drafts/\n*.tmp.md\n!keep.tmp.md\n");
    await writeFile(path.join(root, "note.md"), "# 保留");
    await writeFile(path.join(root, "keep.tmp.md"), "# 反向包含");
    await writeFile(path.join(root, "drafts", "ignored.md"), "# 草稿");
    await writeFile(path.join(root, "nested", ".gitignore"), "*.md\n!visible.md\n");
    await writeFile(path.join(root, "nested", "private.md"), "# 被嵌套规则忽略");
    await writeFile(path.join(root, "nested", "visible.md"), "# 嵌套反向包含");
    await writeFile(path.join(root, "custom", "drop.md"), "# 自定义忽略");
    await writeFile(path.join(root, "custom", "keep.md"), "# 自定义反向包含");

    const index = new DocumentIndex(root, [], ["custom/**", "!custom/keep.md"]);
    const report = await index.rebuild();

    expect(index.list().map((document) => document.path)).toEqual([
      "custom/keep.md",
      "keep.tmp.md",
      "nested/visible.md",
      "note.md",
    ]);
    expect(report.skippedByReason.gitignore).toBe(2);
    expect(report.skippedByReason["configured-ignore"]).toBe(1);
    expect(index.isIgnored("nested/private.md", false)).toBe(true);
    expect(index.isIgnored("nested/visible.md", false)).toBe(false);
  });

  it("filters search results by directory, modification time, and file type", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "note-manager-filter-test-"));
    createdDirectories.push(root);
    await mkdir(path.join(root, "archive"));
    await mkdir(path.join(root, "current"));
    const archivedPath = path.join(root, "archive", "old.md");
    const currentPath = path.join(root, "current", "recent.md");
    await writeFile(archivedPath, "# 历史记录\n共同关键词");
    await writeFile(currentPath, "# 最新记录\n共同关键词");
    await utimes(archivedPath, new Date("2025-01-01T00:00:00.000Z"), new Date("2025-01-01T00:00:00.000Z"));
    await utimes(currentPath, new Date("2026-06-01T00:00:00.000Z"), new Date("2026-06-01T00:00:00.000Z"));

    const index = new DocumentIndex(root, []);
    await index.rebuild();

    expect(index.search("共同关键词", { scope: "current" }).map((document) => document.path)).toEqual([
      "current/recent.md",
    ]);
    expect(index.search("共同关键词", { modifiedAfter: "2026-01-01T00:00:00.000Z" })[0]?.path).toBe(
      "current/recent.md",
    );
    expect(index.search("共同关键词", { fileType: "md" })).toHaveLength(2);
    expect(index.search("共同关键词", { fileType: ".markdown" })).toHaveLength(0);
    expect(index.search("", { scope: "archive", fileType: ".md" })[0]?.path).toBe("archive/old.md");
  });
});
