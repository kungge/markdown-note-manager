import type { DocumentSummary } from "./types";

export type ModifiedWithin = "" | "day" | "week" | "month" | "year";

export interface SearchFilters {
  scope: string;
  modifiedWithin: ModifiedWithin;
  fileType: string;
}

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  scope: "",
  modifiedWithin: "",
  fileType: "",
};

const MODIFIED_WITHIN_MILLISECONDS: Record<Exclude<ModifiedWithin, "">, number> = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
  year: 365 * 24 * 60 * 60 * 1000,
};

export function modifiedAfterFor(value: ModifiedWithin, now = Date.now()): string {
  if (!value) return "";
  return new Date(now - MODIFIED_WITHIN_MILLISECONDS[value]).toISOString();
}

export function directoryOptions(documents: DocumentSummary[]): string[] {
  const directories = new Set<string>();
  for (const document of documents) {
    const parts = document.path.split("/");
    parts.pop();
    for (let length = 1; length <= parts.length; length += 1) {
      directories.add(parts.slice(0, length).join("/"));
    }
  }
  return [...directories].sort((left, right) => left.localeCompare(right, "zh-CN"));
}

export function fileTypeOptions(documents: DocumentSummary[]): string[] {
  const fileTypes = new Set<string>();
  for (const document of documents) {
    const fileName = document.path.split("/").at(-1) ?? "";
    const dotIndex = fileName.lastIndexOf(".");
    if (dotIndex > 0) fileTypes.add(fileName.slice(dotIndex).toLocaleLowerCase());
  }
  return [...fileTypes].sort();
}

function fileTypeLabel(fileType: string): string {
  if (fileType === ".md" || fileType === ".markdown") return `Markdown (${fileType})`;
  return fileType.slice(1).toLocaleUpperCase();
}

export function SearchFilterBar({
  documents,
  filters,
  onChange,
  onReset,
}: {
  documents: DocumentSummary[];
  filters: SearchFilters;
  onChange: (filters: SearchFilters) => void;
  onReset: () => void;
}) {
  const directories = directoryOptions(documents);
  const fileTypes = fileTypeOptions(documents);
  const activeCount = Number(Boolean(filters.scope))
    + Number(Boolean(filters.modifiedWithin))
    + Number(Boolean(filters.fileType));

  return (
    <div className="search-filters" aria-label="搜索筛选条件">
      <label>
        <span>目录</span>
        <select
          value={filters.scope}
          onChange={(event) => onChange({ ...filters, scope: event.target.value })}
          aria-label="筛选目录"
        >
          <option value="">全部目录</option>
          {directories.map((directory) => (
            <option key={directory} value={directory}>{directory}</option>
          ))}
        </select>
      </label>
      <label>
        <span>修改时间</span>
        <select
          value={filters.modifiedWithin}
          onChange={(event) => onChange({
            ...filters,
            modifiedWithin: event.target.value as ModifiedWithin,
          })}
          aria-label="筛选修改时间"
        >
          <option value="">不限时间</option>
          <option value="day">最近 24 小时</option>
          <option value="week">最近 7 天</option>
          <option value="month">最近 30 天</option>
          <option value="year">最近 1 年</option>
        </select>
      </label>
      <label>
        <span>文件类型</span>
        <select
          value={filters.fileType}
          onChange={(event) => onChange({ ...filters, fileType: event.target.value })}
          aria-label="筛选文件类型"
        >
          <option value="">全部类型</option>
          {fileTypes.map((fileType) => (
            <option key={fileType} value={fileType}>{fileTypeLabel(fileType)}</option>
          ))}
        </select>
      </label>
      <button type="button" onClick={onReset} disabled={activeCount === 0}>
        清除{activeCount > 0 ? ` (${activeCount})` : ""}
      </button>
    </div>
  );
}
