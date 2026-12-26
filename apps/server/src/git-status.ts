import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { GitFileStatus, GitStatusResult } from "./types.js";
import { isHiddenPortablePath, toPortablePath } from "./path-security.js";

const execFileAsync = promisify(execFile);

function stripWorkspacePrefix(filePath: string, workspaceRelative: string): string | null {
  if (workspaceRelative === ".") return filePath;
  const prefix = `${workspaceRelative}/`;
  return filePath.startsWith(prefix) ? filePath.slice(prefix.length) : null;
}

function parseGitStatus(stdout: string, workspaceRelative: string, hiddenPaths: string[]): GitStatusResult {
  const [header, ...entries] = stdout.split("\0");
  const branchName = header.slice(3).split("...")[0]
    .replace(/^(?:No commits yet on |Initial commit on )/, "");
  const branch = branchName && branchName !== "HEAD (no branch)" ? branchName : null;
  const files: GitFileStatus[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.length < 4) continue;
    const indexStatus = entry[0];
    const workTreeStatus = entry[1];
    const hasOriginalPath = /[RC]/.test(entry.slice(0, 2));
    // In porcelain v1 with -z the destination comes first, followed by the source.
    const original = hasOriginalPath ? entries[++index] : undefined;
    const relative = stripWorkspacePrefix(entry.slice(3), workspaceRelative);
    if (!relative || isHiddenPortablePath(relative, hiddenPaths)) continue;

    const originalPath = original ? stripWorkspacePrefix(original, workspaceRelative) : null;
    files.push({
      path: relative,
      indexStatus,
      workTreeStatus,
      ...(originalPath && !isHiddenPortablePath(originalPath, hiddenPaths) ? { originalPath } : {}),
    });
  }
  return { available: true, branch, files };
}

export async function readGitStatus(
  workspaceRoot: string,
  hiddenPaths: string[] = [],
): Promise<GitStatusResult> {
  try {
    const realWorkspaceRoot = await realpath(workspaceRoot);
    const { stdout: rootOutput } = await execFileAsync(
      "git",
      ["-C", realWorkspaceRoot, "rev-parse", "--show-toplevel"],
      { encoding: "utf8" },
    );
    const gitRoot = rootOutput.replace(/\r?\n$/, "");
    const workspaceRelative = toPortablePath(path.relative(gitRoot, realWorkspaceRoot)) || ".";
    const { stdout } = await execFileAsync(
      "git",
      [
        "-C",
        gitRoot,
        "--no-optional-locks",
        "--literal-pathspecs",
        "status",
        "--porcelain=v1",
        "-z",
        "--branch",
        "--renames",
        "--untracked-files=all",
        "--",
        workspaceRelative,
      ],
      { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
    );

    return parseGitStatus(stdout, workspaceRelative, hiddenPaths);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const message = code === "ENOENT"
      ? "找不到 Git，请检查本机是否已安装 Git。"
      : "无法读取 Git 状态，请确认工作区位于可访问的 Git 仓库中。";
    return { available: false, branch: null, files: [], message };
  }
}
