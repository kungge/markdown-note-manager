import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { readGitStatus } from "./git-status.js";

it("reports both Git status columns and keeps rename paths inside the visible workspace", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "note-manager-git-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);
  const workspace = path.join(root, "notes [draft]");
  const files = ["旧 笔记.md", "mixed.md", "deleted.md", "private/hidden.md"];
  try {
    git("init", "-b", "notes");
    await mkdir(path.join(workspace, "private"), { recursive: true });
    await Promise.all(files.map((file) => writeFile(path.join(workspace, file), file)));
    await writeFile(path.join(root, "outside.md"), "outside");
    git("add", "--all");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-m", "initial");

    const workspacePrefix = path.basename(workspace);
    const renamed = process.platform === "win32" ? "新 笔记.md" : "新 -> 笔记.md";
    git("mv", "--", `${workspacePrefix}/旧 笔记.md`, `${workspacePrefix}/${renamed}`);
    await rename(path.join(workspace, "private/hidden.md"), path.join(workspace, "visible.md"));
    await writeFile(path.join(workspace, "mixed.md"), "staged");
    git("add", "--all");
    await writeFile(path.join(workspace, "mixed.md"), "worktree");
    await rm(path.join(workspace, "deleted.md"));
    await writeFile(path.join(workspace, "未跟踪 #1.md"), "new");
    await writeFile(path.join(root, "outside.md"), "outside changed");

    const status = await readGitStatus(workspace, ["private"]);
    expect(status).toMatchObject({ available: true, branch: "notes" });
    expect(status.files).toHaveLength(5);
    expect(status.files).toEqual(expect.arrayContaining([
      { path: renamed, originalPath: "旧 笔记.md", indexStatus: "R", workTreeStatus: " " },
      { path: "visible.md", indexStatus: "R", workTreeStatus: " " },
      { path: "mixed.md", indexStatus: "M", workTreeStatus: "M" },
      { path: "deleted.md", indexStatus: " ", workTreeStatus: "D" },
      { path: "未跟踪 #1.md", indexStatus: "?", workTreeStatus: "?" },
    ]));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
