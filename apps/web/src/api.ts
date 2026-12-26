import type {
  DocumentDetail,
  DocumentSummary,
  GitStatusResult,
  SearchHit,
  WorkspaceInfo,
} from "./types";

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(payload?.message ?? `Request failed: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export async function getWorkspace(): Promise<WorkspaceInfo> {
  return getJson("/api/workspace");
}

export async function selectWorkspace(): Promise<{
  selected: boolean;
  canceled: boolean;
  workspace: WorkspaceInfo;
}> {
  const response = await fetch("/api/workspace/select", {
    method: "POST",
    headers: { "x-note-manager-request": "workspace-ui" },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(payload?.message ?? `Request failed: ${response.status}`);
  }
  return response.json();
}

export async function rebuildIndex(): Promise<WorkspaceInfo> {
  const response = await fetch("/api/workspace/rebuild", {
    method: "POST",
    headers: { "x-note-manager-request": "workspace-ui" },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(payload?.message ?? `Request failed: ${response.status}`);
  }
  return response.json();
}

export async function getDocuments(): Promise<DocumentSummary[]> {
  const result = await getJson<{ documents: DocumentSummary[] }>("/api/documents");
  return result.documents;
}

export async function getDocument(path: string): Promise<DocumentDetail> {
  return getJson(`/api/document?path=${encodeURIComponent(path)}`);
}

export async function searchDocuments(
  query: string,
  filters: { scope?: string; modifiedAfter?: string; fileType?: string } = {},
): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q: query });
  if (filters.scope) params.set("scope", filters.scope);
  if (filters.modifiedAfter) params.set("modifiedAfter", filters.modifiedAfter);
  if (filters.fileType) params.set("fileType", filters.fileType);
  const result = await getJson<{ results: SearchHit[] }>(`/api/search?${params}`);
  return result.results;
}

export async function getGitStatus(): Promise<GitStatusResult> {
  return getJson("/api/git/status");
}
