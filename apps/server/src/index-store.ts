import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { WorkspaceIgnoreRules } from "./ignore-rules.js";
import { isHiddenPath, toPortablePath } from "./path-security.js";
import { parseMarkdown } from "./markdown.js";
import type {
  DocumentSummary,
  IndexedDocument,
  ScanSkipReason,
  ScanStatus,
  SearchHit,
  SearchMatch,
} from "./types.js";

const DEFAULT_IGNORED_DIRECTORIES = new Set([
  ".git",
  ".idea",
  ".vscode",
  "node_modules",
  "dist",
  "build",
  "coverage",
]);

function hasIgnoredDirectory(relativePath: string, isDirectory: boolean): boolean {
  const segments = toPortablePath(relativePath).split("/").filter(Boolean);
  const directories = isDirectory ? segments : segments.slice(0, -1);
  return directories.some((segment) =>
    segment.startsWith(".") || DEFAULT_IGNORED_DIRECTORIES.has(segment),
  );
}

const MAX_REPORTED_ISSUES = 100;
const SNIPPET_TRAILING_CONTEXT = 110;

export function createIdleScanStatus(): ScanStatus {
  return {
    status: "idle",
    workspaceName: null,
    scannedEntries: 0,
    indexedFiles: 0,
    skippedEntries: 0,
    errorEntries: 0,
    skippedByReason: {
      "configured-hidden": 0,
      "configured-ignore": 0,
      "gitignore": 0,
      "dot-directory": 0,
      "default-ignored": 0,
      "symbolic-link": 0,
      "non-markdown": 0,
    },
    issues: [],
    truncatedIssues: 0,
    currentPath: null,
    startedAt: null,
    finishedAt: null,
  };
}

function cloneScanStatus(status: ScanStatus): ScanStatus {
  return {
    ...status,
    skippedByReason: { ...status.skippedByReason },
    issues: [...status.issues],
  };
}

function summary(document: IndexedDocument): DocumentSummary {
  const { content: _content, body: _body, frontMatter: _frontMatter, ...rest } = document;
  return rest;
}

function findMatches(text: string, query: string, forSnippet = false): SearchMatch[] {
  const matches: SearchMatch[] = [];
  if (!query) return matches;

  const normalized = text.toLowerCase();
  let start = normalized.indexOf(query);
  if (start === -1) return matches;

  // A lowercase expansion such as İ → i + combining dot changes string offsets.
  let offsets: number[] | undefined;
  if (normalized.length !== text.length) {
    offsets = [];
    let offset = 0;
    for (const character of text) {
      const width = character.toLowerCase().length;
      for (let index = 0; index < width; index += 1) offsets.push(offset);
      offset += character.length;
    }
    offsets.push(text.length);
  }

  while (start !== -1) {
    const end = start + query.length;
    const originalStart = offsets?.[start] ?? start;
    const lastCharacter = offsets?.[end - 1];
    const originalEnd = lastCharacter === undefined
      ? end
      : lastCharacter + String.fromCodePoint(text.codePointAt(lastCharacter)!).length;
    // Body ranking caps at 20 hits. Past that, keep only matches visible in the excerpt.
    if (forSnippet && matches.length >= 20 && originalEnd > matches[0].end + SNIPPET_TRAILING_CONTEXT) break;
    const previous = matches.at(-1);
    if (previous && originalStart < previous.end) previous.end = originalEnd;
    else matches.push({ start: originalStart, end: originalEnd });
    start = normalized.indexOf(query, end);
  }
  return matches;
}

function createSnippet(body: string, bodyMatches: SearchMatch[]) {
  const firstMatch = bodyMatches[0];
  if (!firstMatch) {
    return { snippet: body.replace(/\s+/g, " ").trim().slice(0, 180), matches: [] };
  }

  const start = Math.max(0, firstMatch.start - 70);
  const end = Math.min(body.length, firstMatch.end + SNIPPET_TRAILING_CONTEXT);
  let snippet = start > 0 ? "…" : "";
  let offset = start;
  const matches: SearchMatch[] = [];
  for (const match of bodyMatches) {
    if (match.end > end) break;
    snippet += body.slice(offset, match.start).replace(/\s+/g, " ");
    const matchStart = snippet.length;
    snippet += body.slice(match.start, match.end).replace(/\s+/g, " ");
    matches.push({ start: matchStart, end: snippet.length });
    offset = match.end;
  }
  snippet += body.slice(offset, end).replace(/\s+/g, " ");
  if (end < body.length) snippet += "…";
  return { snippet, matches };
}

export class DocumentIndex {
  private readonly documents = new Map<string, IndexedDocument>();
  private ignoreRules: WorkspaceIgnoreRules;

  constructor(
    private readonly workspaceRoot: string,
    private readonly hiddenPaths: string[],
    private readonly configuredIgnorePatterns: string[] = [],
  ) {
    this.ignoreRules = new WorkspaceIgnoreRules(workspaceRoot, configuredIgnorePatterns);
  }

  async rebuild(onProgress?: (status: ScanStatus) => void): Promise<ScanStatus> {
    const nextDocuments = new Map<string, IndexedDocument>();
    const nextIgnoreRules = new WorkspaceIgnoreRules(
      this.workspaceRoot,
      this.configuredIgnorePatterns,
    );
    const report: ScanStatus = {
      ...createIdleScanStatus(),
      status: "scanning",
      workspaceName: path.basename(this.workspaceRoot),
      startedAt: new Date().toISOString(),
    };

    const publish = () => onProgress?.(cloneScanStatus(report));
    const recordSkip = (reason: ScanSkipReason) => {
      report.skippedEntries += 1;
      report.skippedByReason[reason] += 1;
    };
    const recordError = (relativePath: string, error: unknown) => {
      report.errorEntries += 1;
      const rawMessage = error instanceof Error ? error.message : "Unknown scan error.";
      const message = rawMessage.replaceAll(this.workspaceRoot, ".");
      if (report.issues.length < MAX_REPORTED_ISSUES) {
        report.issues.push({ path: relativePath || ".", message });
      } else {
        report.truncatedIssues += 1;
      }
    };

    publish();

    const visit = async (directory: string): Promise<void> => {
      try {
        await nextIgnoreRules.loadGitIgnore(directory);
      } catch (error) {
        const relativeDirectory = toPortablePath(path.relative(this.workspaceRoot, directory));
        const gitignorePath = relativeDirectory ? `${relativeDirectory}/.gitignore` : ".gitignore";
        recordError(gitignorePath, error);
        publish();
      }

      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch (error) {
        recordError(toPortablePath(path.relative(this.workspaceRoot, directory)) || ".", error);
        publish();
        return;
      }
      await Promise.all(
        entries.map(async (entry) => {
          const absolutePath = path.join(directory, entry.name);
          const relativePath = toPortablePath(path.relative(this.workspaceRoot, absolutePath));
          report.scannedEntries += 1;
          report.currentPath = relativePath;

          if (entry.isSymbolicLink()) {
            recordSkip("symbolic-link");
            publish();
            return;
          }

          if (entry.isDirectory()) {
            if (isHiddenPath(relativePath, this.hiddenPaths)) {
              recordSkip("configured-hidden");
            } else if (entry.name.startsWith(".")) {
              recordSkip("dot-directory");
            } else if (DEFAULT_IGNORED_DIRECTORIES.has(entry.name)) {
              recordSkip("default-ignored");
            } else {
              const ignored = nextIgnoreRules.match(relativePath, true);
              if (ignored.ignored && ignored.reason) recordSkip(ignored.reason);
              else await visit(absolutePath);
            }
            publish();
            return;
          }

          if (isHiddenPath(relativePath, this.hiddenPaths)) {
            recordSkip("configured-hidden");
          } else {
            const ignored = nextIgnoreRules.match(relativePath, false);
            if (ignored.ignored && ignored.reason) {
              recordSkip(ignored.reason);
            } else if (!entry.isFile() || !entry.name.toLocaleLowerCase().endsWith(".md")) {
              recordSkip("non-markdown");
            } else {
              try {
                const [content, info] = await Promise.all([
                  readFile(absolutePath, "utf8"),
                  stat(absolutePath),
                ]);
                nextDocuments.set(
                  relativePath,
                  parseMarkdown(relativePath, content, info.size, info.mtime),
                );
                report.indexedFiles += 1;
              } catch (error) {
                recordError(relativePath, error);
              }
            }
          }
          publish();
        }),
      );
    };

    await visit(this.workspaceRoot);
    this.documents.clear();
    for (const [key, value] of nextDocuments) this.documents.set(key, value);
    this.ignoreRules = nextIgnoreRules;
    report.status = "completed";
    report.currentPath = null;
    report.finishedAt = new Date().toISOString();
    publish();
    return cloneScanStatus(report);
  }

  isIgnored(relativePath: string, isDirectory: boolean): boolean {
    if (isHiddenPath(relativePath, this.hiddenPaths)) return true;
    if (hasIgnoredDirectory(relativePath, isDirectory)) return true;
    return this.ignoreRules.match(relativePath, isDirectory).ignored;
  }

  list(): DocumentSummary[] {
    return [...this.documents.values()]
      .map(summary)
      .sort((left, right) => left.path.localeCompare(right.path, "zh-CN"));
  }

  get(relativePath: string): IndexedDocument | undefined {
    return this.documents.get(relativePath);
  }

  search(
    rawQuery: string,
    filters: { scope?: string; modifiedAfter?: string; fileType?: string } = {},
  ): SearchHit[] {
    const query = rawQuery.trim().toLowerCase();
    const scope = (filters.scope ?? "").replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
    const fileType = (filters.fileType ?? "").trim().toLocaleLowerCase();
    const normalizedFileType = fileType && !fileType.startsWith(".") ? `.${fileType}` : fileType;
    const modifiedAfter = filters.modifiedAfter ? Date.parse(filters.modifiedAfter) : null;
    if (!query && !scope && !normalizedFileType && modifiedAfter === null) return [];
    if (modifiedAfter !== null && Number.isNaN(modifiedAfter)) return [];

    return [...this.documents.values()]
      .filter((document) => !scope || document.path === scope || document.path.startsWith(`${scope}/`))
      .filter((document) => !normalizedFileType || path.posix.extname(document.path).toLocaleLowerCase() === normalizedFileType)
      .filter((document) => modifiedAfter === null || Date.parse(document.modifiedAt) >= modifiedAfter)
      .map((document) => {
        const titleMatches = findMatches(document.title, query);
        const pathMatches = findMatches(document.path, query);
        const bodyMatches = findMatches(document.body, query, true);
        const score = titleMatches.length * 30 + pathMatches.length * 12 + Math.min(bodyMatches.length, 20) * 2;
        if (query && score === 0) return null;
        const { snippet, matches } = createSnippet(document.body, bodyMatches);
        return { ...summary(document), score, snippet, matches: { title: titleMatches, path: pathMatches, snippet: matches } };
      })
      .filter((hit): hit is SearchHit => hit !== null)
      .sort((left, right) => right.score - left.score || right.modifiedAt.localeCompare(left.modifiedAt))
      .slice(0, 100);
  }
}
