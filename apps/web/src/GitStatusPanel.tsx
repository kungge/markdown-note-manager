import { useRef, useState } from "react";
import type { GitFileStatus, GitStatusResult } from "./types";

const STATUS_LABELS: Record<string, string> = {
  A: "新增",
  M: "修改",
  D: "删除",
  R: "重命名",
  C: "复制",
  T: "类型变更",
  U: "冲突",
};
const CONFLICTS = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
const CONFLICT_LABELS: Record<string, string> = {
  A: "新增",
  D: "删除",
  U: "未合并",
};

function statusLabel(status: string, conflicts: boolean): string {
  const labels = conflicts ? CONFLICT_LABELS : STATUS_LABELS;
  return labels[status] ?? (status === " " ? "—" : status);
}

function GitFileRow({ file, onOpen }: { file: GitFileStatus; onOpen?: () => void }) {
  const code = file.indexStatus + file.workTreeStatus;
  const untracked = code === "??";
  const conflict = CONFLICTS.has(code);
  const filePath = <span className="git-file-path">{file.path}</span>;

  return (
    <tr>
      <td>
        {onOpen ? <button type="button" className="git-file-link" onClick={onOpen}>{filePath}</button> : filePath}
        {file.originalPath && <small className="git-original-path">原路径：{file.originalPath}</small>}
        {conflict && <small className="git-conflict">冲突（{code}）</small>}
      </td>
      <td>{untracked ? "—" : statusLabel(file.indexStatus, conflict)}</td>
      <td>{untracked ? "未跟踪" : statusLabel(file.workTreeStatus, conflict)}</td>
    </tr>
  );
}

export function GitStatusPanel({
  status,
  documentPaths,
  onOpenDocument,
  onRefresh,
}: {
  status: GitStatusResult | null;
  documentPaths: ReadonlySet<string>;
  onOpenDocument: (path: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const count = status?.files.length ?? 0;
  const branch = status?.branch ?? "游离 HEAD";
  const summary = status?.available ? `${branch} · ${count ? `${count} 项变更` : "无变更"}` : "Git 不可用";

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError("");
    try {
      await onRefresh();
    } catch {
      setError("刷新 Git 状态失败，请重试。");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={`git-pill${count ? " dirty" : ""}`}
        title={summary}
        aria-label={`查看 Git 文件状态，${summary}`}
        aria-haspopup="dialog"
        onClick={() => {
          dialogRef.current?.showModal();
          void refresh();
        }}
      >
        <span aria-hidden="true">⑂</span><span className="git-pill-summary">{summary}</span>
      </button>
      <dialog className="git-dialog" ref={dialogRef} aria-labelledby="git-dialog-title">
        <div className="git-dialog-header">
          <div>
            <h2 id="git-dialog-title">Git 文件状态</h2>
            {status?.available && <p>{branch} · {count} 项变更</p>}
          </div>
          <button type="button" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? "刷新中…" : "刷新"}
          </button>
          <button type="button" autoFocus onClick={() => dialogRef.current?.close()} aria-label="关闭 Git 文件状态">×</button>
        </div>
        <div className="git-dialog-content" aria-busy={refreshing}>
          {error && <p className="git-empty" role="alert">{error}</p>}
          {status?.available && count > 0 ? (
            <table>
              <thead><tr><th scope="col">文件</th><th scope="col">暂存区</th><th scope="col">工作树</th></tr></thead>
              <tbody>
                {status.files.map((file) => (
                  <GitFileRow key={`${file.indexStatus}${file.workTreeStatus} ${file.path}`} file={file} onOpen={
                    file.workTreeStatus !== "D" && documentPaths.has(file.path) ? () => {
                      dialogRef.current?.close();
                      onOpenDocument(file.path);
                    } : undefined
                  } />
                ))}
              </tbody>
            </table>
          ) : (
            <p className="git-empty">{status?.available ? "当前工作区没有 Git 文件变更。" : status?.message ?? "正在读取 Git 状态…"}</p>
          )}
        </div>
      </dialog>
    </>
  );
}
