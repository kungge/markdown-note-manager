import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArticleSearchBar } from "./ArticleSearchBar";
import { getDocument, getDocuments, getGitStatus, getWorkspace, rebuildIndex, searchDocuments, selectWorkspace } from "./api";
import { DocumentOutline } from "./DocumentOutline";
import { ExportMenu } from "./ExportMenu";
import { FolderTree } from "./FolderTree";
import { GitStatusPanel } from "./GitStatusPanel";
import { MarkdownPreview } from "./MarkdownPreview";
import { formatRelativeTime } from "./path-utils";
import { buildDocumentUrl, headingFromLocation } from "./reading-utils";
import { ScanStatusPanel } from "./ScanStatusPanel";
import {
  EMPTY_SEARCH_FILTERS,
  modifiedAfterFor,
  SearchFilterBar,
  type SearchFilters,
} from "./SearchFilterBar";
import { SearchMatchText } from "./SearchMatchText";
import { SourceView } from "./SourceView";
import type {
  DocumentDetail,
  DocumentSummary,
  GitStatusResult,
  ScanStatus,
  SearchHit,
  WorkspaceInfo,
} from "./types";
import { useArticleSearch } from "./useArticleSearch";
import { vscodeUrl } from "./vscode";

type Theme = "light" | "dark";

interface OpenDocumentOptions {
  updateUrl?: boolean;
  replaceUrl?: boolean;
  heading?: string;
}

function initialTheme(): Theme {
  const stored = window.localStorage.getItem("note-manager-theme");
  if (stored === "light" || stored === "dark") return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceInfo>({
    configured: false,
    root: null as string | null,
    name: "尚未选择工作区",
    documentCount: 0,
    readOnly: true,
    scan: {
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
    },
  });
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [activeDocument, setActiveDocument] = useState<DocumentDetail | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [searchFilters, setSearchFilters] = useState<SearchFilters>(EMPTY_SEARCH_FILTERS);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [searchPending, setSearchPending] = useState(false);
  const [git, setGit] = useState<GitStatusResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [sourceMode, setSourceMode] = useState(false);
  const [articleSearchOpen, setArticleSearchOpen] = useState(false);
  const [articleQuery, setArticleQuery] = useState("");
  const [readingProgress, setReadingProgress] = useState(0);
  const [activeHeading, setActiveHeading] = useState("");
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [toast, setToast] = useState("");
  const [selectingWorkspace, setSelectingWorkspace] = useState(false);
  const [rebuildPending, setRebuildPending] = useState(false);

  const documentScrollRef = useRef<HTMLDivElement>(null);
  const articleRootRef = useRef<HTMLDivElement>(null);
  const pendingHeadingRef = useRef("");
  const toastTimerRef = useRef<number | undefined>(undefined);
  const gitRequestRef = useRef(0);

  const articleSearch = useArticleSearch(articleRootRef, articleQuery, activeDocument?.path ?? "");

  const showToast = useCallback((message: string) => {
    window.clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2200);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("note-manager-theme", theme);
  }, [theme]);

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  const refreshGitStatus = useCallback(async () => {
    const request = ++gitRequestRef.current;
    const nextGit = await getGitStatus();
    if (request === gitRequestRef.current) setGit(nextGit);
  }, []);

  const loadOverview = useCallback(async () => {
    const [nextWorkspace, nextDocuments] = await Promise.all([
      getWorkspace(),
      getDocuments(),
      refreshGitStatus(),
    ]);
    setWorkspace(nextWorkspace);
    setDocuments(nextDocuments);
    return nextDocuments;
  }, [refreshGitStatus]);

  const openDocument = useCallback(async (path: string, options: OpenDocumentOptions = {}) => {
    try {
      setError("");
      const nextDocument = await getDocument(path);
      pendingHeadingRef.current = options.heading ?? "";
      setActiveDocument(nextDocument);
      if (options.updateUrl !== false) {
        const url = buildDocumentUrl(path, options.heading);
        if (options.replaceUrl) window.history.replaceState({}, "", url);
        else window.history.pushState({}, "", url);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法打开笔记");
    }
  }, []);

  const scrollToHeading = useCallback((slug: string, updateUrl = true) => {
    const target = articleRootRef.current?.querySelector<HTMLElement>(`#${CSS.escape(slug)}`);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveHeading(slug);
    if (updateUrl && activeDocument) {
      window.history.replaceState({}, "", buildDocumentUrl(activeDocument.path, slug));
    }
  }, [activeDocument]);

  useEffect(() => {
    loadOverview()
      .then((items) => {
        const requestedPath = new URLSearchParams(window.location.search).get("path");
        const target = items.find((item) => item.path === requestedPath) ?? items[0];
        if (target) {
          return openDocument(target.path, {
            updateUrl: false,
            heading: requestedPath ? headingFromLocation() : "",
          });
        }
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "工作区加载失败"))
      .finally(() => setLoading(false));
  }, [loadOverview, openDocument]);

  const chooseWorkspace = useCallback(async () => {
    setSelectingWorkspace(true);
    setError("");
    try {
      const result = await selectWorkspace();
      if (!result.selected) return;

      setActiveDocument(null);
      setQuery("");
      setResults([]);
      setSearchFilters(EMPTY_SEARCH_FILTERS);
      setSearchPanelOpen(false);
      const items = await loadOverview();
      const first = items[0];
      if (first) await openDocument(first.path, { replaceUrl: true });
      else window.history.replaceState({}, "", window.location.pathname);
      showToast(`已切换到“${result.workspace.name}”`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法选择工作区");
    } finally {
      setSelectingWorkspace(false);
    }
  }, [loadOverview, openDocument, showToast]);

  const rebuildWorkspaceIndex = useCallback(async () => {
    setRebuildPending(true);
    setError("");
    try {
      const nextWorkspace = await rebuildIndex();
      setWorkspace(nextWorkspace);
      await loadOverview();
      showToast(`索引重建完成，共 ${nextWorkspace.documentCount} 篇笔记`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法重建工作区索引");
    } finally {
      setRebuildPending(false);
    }
  }, [loadOverview, showToast]);

  useEffect(() => {
    const onPopState = () => {
      const path = new URLSearchParams(window.location.search).get("path");
      if (path) void openDocument(path, { updateUrl: false, heading: headingFromLocation() });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [openDocument]);

  useEffect(() => {
    setDetailsExpanded(false);
    setSourceMode(false);
    setArticleSearchOpen(false);
    setArticleQuery("");
    setReadingProgress(0);
    documentScrollRef.current?.scrollTo({ top: 0 });
    const firstHeading = activeDocument?.headings.find((heading) => heading.level >= 2)?.slug ?? "";
    setActiveHeading(firstHeading);

    const pendingHeading = pendingHeadingRef.current || headingFromLocation();
    pendingHeadingRef.current = "";
    if (pendingHeading) {
      const timer = window.setTimeout(() => scrollToHeading(pendingHeading, false), 0);
      return () => window.clearTimeout(timer);
    }
  }, [activeDocument?.path, scrollToHeading]);

  const activeSearchFilterCount = Number(Boolean(searchFilters.scope))
    + Number(Boolean(searchFilters.modifiedWithin))
    + Number(Boolean(searchFilters.fileType));
  const hasSearchCriteria = Boolean(query.trim()) || activeSearchFilterCount > 0;
  const searchRequestFilters = useMemo(() => ({
    scope: searchFilters.scope,
    modifiedAfter: modifiedAfterFor(searchFilters.modifiedWithin),
    fileType: searchFilters.fileType,
  }), [searchFilters.fileType, searchFilters.modifiedWithin, searchFilters.scope]);

  useEffect(() => {
    let canceled = false;
    const timeout = window.setTimeout(() => {
      if (!hasSearchCriteria) {
        setResults([]);
        setSearchPending(false);
        return;
      }
      setSearchPending(true);
      searchDocuments(query, searchRequestFilters)
        .then((nextResults) => {
          if (!canceled) setResults(nextResults);
        })
        .catch((reason) => {
          if (!canceled) setError(reason instanceof Error ? reason.message : "搜索失败");
        })
        .finally(() => {
          if (!canceled) setSearchPending(false);
        });
    }, 180);
    return () => {
      canceled = true;
      window.clearTimeout(timeout);
    };
  }, [hasSearchCriteria, query, searchRequestFilters]);

  useEffect(() => {
    const source = new EventSource("/api/events");
    let refreshTimer = 0;
    source.addEventListener("scan-status", (event) => {
      try {
        const scan = JSON.parse((event as MessageEvent<string>).data) as ScanStatus;
        setWorkspace((current) => ({ ...current, scan }));
        if (scan.status === "completed") {
          void loadOverview().catch((reason) => {
            setError(reason instanceof Error ? reason.message : "扫描结果加载失败");
          });
        }
      } catch {
        // Ignore malformed event payloads and keep the latest valid scan state.
      }
    });
    source.addEventListener("workspace-change", (event) => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(async () => {
        const items = await loadOverview();
        let kind = "files-changed";
        try {
          kind = (JSON.parse((event as MessageEvent<string>).data) as { kind?: string }).kind ?? kind;
        } catch {
          // Older event payloads did not include a change kind.
        }
        if (kind === "workspace-selected") {
          setActiveDocument(null);
          const first = items[0];
          if (first) await openDocument(first.path, { replaceUrl: true });
          else window.history.replaceState({}, "", window.location.pathname);
          return;
        }
        if (activeDocument && items.some((item) => item.path === activeDocument.path)) {
          await openDocument(activeDocument.path, { updateUrl: false });
        }
        if (hasSearchCriteria) setResults(await searchDocuments(query, searchRequestFilters));
      }, 200);
    });
    return () => {
      window.clearTimeout(refreshTimer);
      source.close();
    };
  }, [activeDocument?.path, hasSearchCriteria, loadOverview, openDocument, query, searchRequestFilters]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "f" && activeDocument) {
        event.preventDefault();
        setSourceMode(false);
        setArticleSearchOpen(true);
      }
      if (event.key === "Escape" && articleSearchOpen) {
        setArticleSearchOpen(false);
        setArticleQuery("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDocument, articleSearchOpen]);

  const updateReadingState = useCallback(() => {
    const container = documentScrollRef.current;
    if (!container) return;
    const available = container.scrollHeight - container.clientHeight;
    setReadingProgress(available > 0 ? Math.min(100, (container.scrollTop / available) * 100) : 0);

    if (!activeDocument || sourceMode) return;
    const threshold = container.getBoundingClientRect().top + 100;
    let current = activeDocument.headings.find((heading) => heading.level >= 2)?.slug ?? "";
    for (const heading of activeDocument.headings) {
      if (heading.level < 2 || heading.level > 4) continue;
      const element = articleRootRef.current?.querySelector<HTMLElement>(`#${CSS.escape(heading.slug)}`);
      if (element && element.getBoundingClientRect().top <= threshold) current = heading.slug;
      else if (element) break;
    }
    setActiveHeading(current);
  }, [activeDocument, sourceMode]);

  const resultDocuments = useMemo(() => (hasSearchCriteria ? results : []), [hasSearchCriteria, results]);
  const documentPaths = useMemo(() => new Set(documents.map((document) => document.path)), [documents]);

  const copyDocumentLink = useCallback(async () => {
    if (!activeDocument) return;
    await copyText(buildDocumentUrl(activeDocument.path));
    showToast("文章链接已复制");
  }, [activeDocument, showToast]);

  const copyHeadingLink = useCallback(async (slug: string, title: string) => {
    if (!activeDocument) return;
    const url = buildDocumentUrl(activeDocument.path, slug);
    window.history.replaceState({}, "", url);
    await copyText(url);
    showToast(`“${title}”章节链接已复制`);
  }, [activeDocument, showToast]);

  const copySource = useCallback(async () => {
    if (!activeDocument) return;
    await copyText(activeDocument.content);
    showToast("Markdown 源码已复制");
  }, [activeDocument, showToast]);

  if (loading) {
    return <main className="loading-screen"><div className="spinner" /><p>正在读取工作区…</p></main>;
  }

  return (
    <div className={`app-shell ${sidebarOpen ? "" : "sidebar-collapsed"}`}>
      <header className="topbar">
        <button className="icon-button" onClick={() => setSidebarOpen((value) => !value)} aria-label="切换侧栏">☰</button>
        <div className="brand-mark">M</div>
        <div className="brand-copy" title={workspace.root ?? undefined}><strong>{workspace.name}</strong><span>{workspace.documentCount} 篇笔记 · 只读验证版</span></div>
        <button className="workspace-picker" onClick={() => void chooseWorkspace()} disabled={selectingWorkspace || workspace.scan.status === "scanning"} title={workspace.configured ? "更换工作区" : "选择工作区"}>
          <span>⌘</span>{selectingWorkspace ? "选择中…" : workspace.configured ? "更换工作区" : "选择工作区"}
        </button>
        <label className="search-box">
          <span>⌕</span>
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (event.target.value) setSearchPanelOpen(true);
            }}
            onFocus={() => {
              if (hasSearchCriteria) setSearchPanelOpen(true);
            }}
            placeholder="搜索全部笔记…"
            aria-label="搜索笔记"
          />
          {query && <button onClick={() => setQuery("")} aria-label="清空搜索">×</button>}
          <button
            type="button"
            className={`search-filter-toggle ${searchPanelOpen || activeSearchFilterCount ? "active" : ""}`}
            onClick={(event) => {
              event.preventDefault();
              setSearchPanelOpen((value) => !value);
            }}
            aria-expanded={searchPanelOpen}
            aria-label="搜索筛选"
          >
            筛选{activeSearchFilterCount > 0 && <span>{activeSearchFilterCount}</span>}
          </button>
        </label>
        <button className="theme-toggle" onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "切换到浅色模式" : "切换到暗色模式"} title={theme === "dark" ? "切换到浅色模式" : "切换到暗色模式"}>{theme === "dark" ? "☀" : "☾"}</button>
        <GitStatusPanel status={git} documentPaths={documentPaths} onOpenDocument={openDocument} onRefresh={refreshGitStatus} />
      </header>

      <aside className="sidebar">
        <div className="sidebar-heading">
          <span>文件 <span className="count-badge">{documents.length}</span></span>
          {workspace.root && (
            <a className="sidebar-vscode" href={vscodeUrl(workspace.root, "", true)} aria-label="在 VS Code 中打开工作区">
              <span aria-hidden="true">↗</span> VS Code
            </a>
          )}
        </div>
        <FolderTree documents={documents} activePath={activeDocument?.path ?? ""} onOpen={openDocument} workspaceRoot={workspace.root} />
        <ScanStatusPanel
          scan={workspace.scan}
          canRebuild={workspace.configured}
          rebuildPending={rebuildPending}
          onRebuild={() => void rebuildWorkspaceIndex()}
        />
      </aside>

      <section className={`result-panel ${searchPanelOpen ? "visible" : ""}`}>
        <div className="panel-heading">
          <strong>搜索结果</strong>
          <div className="panel-heading-actions">
            <span>{searchPending ? "搜索中…" : `${resultDocuments.length}${results.length === 100 ? "+" : ""}`}</span>
            <button type="button" onClick={() => setSearchPanelOpen(false)} aria-label="关闭搜索结果">×</button>
          </div>
        </div>
        <SearchFilterBar
          documents={documents}
          filters={searchFilters}
          onChange={(nextFilters) => {
            setSearchFilters(nextFilters);
            setSearchPanelOpen(true);
          }}
          onReset={() => setSearchFilters(EMPTY_SEARCH_FILTERS)}
        />
        <div className="result-list">
          {resultDocuments.map((result) => (
            <button key={result.path} onClick={() => {
              void openDocument(result.path);
              setQuery("");
              setSearchPanelOpen(false);
            }}>
              <strong><SearchMatchText text={result.title} matches={result.matches?.title} /></strong>
              <small><SearchMatchText text={result.path} matches={result.matches?.path} /></small>
              <p><SearchMatchText text={result.snippet} matches={result.matches?.snippet} /></p>
            </button>
          ))}
          {!searchPending && !hasSearchCriteria && (
            <div className="empty-state">输入关键词或设置筛选条件</div>
          )}
          {!searchPending && hasSearchCriteria && !resultDocuments.length && (
            <div className="empty-state">没有找到匹配的笔记</div>
          )}
        </div>
      </section>

      <main className="document-panel">
        <div className="reading-progress" aria-hidden="true"><span style={{ width: `${readingProgress}%` }} /></div>
        {error && <div className="error-banner">{error}<button onClick={() => setError("")}>×</button></div>}
        {!workspace.configured ? (
          <div className="workspace-setup">
            <div className="workspace-setup-icon">📂</div>
            <h1>{workspace.scan.status === "scanning" ? `正在扫描“${workspace.scan.workspaceName ?? "工作区"}”` : "选择 Markdown 工作区"}</h1>
            <p>{workspace.scan.status === "scanning" ? `已检查 ${workspace.scan.scannedEntries} 项，发现 ${workspace.scan.indexedFiles} 篇 Markdown 笔记。` : "选择一个本地目录后，应用会以只读方式扫描其中的 Markdown 文件。"}</p>
            {workspace.scan.status !== "scanning" && (
              <button onClick={() => void chooseWorkspace()} disabled={selectingWorkspace}>
                {selectingWorkspace ? "正在打开目录选择器…" : "选择本地目录"}
              </button>
            )}
            <small>应用不会移动、修改或上传目录中的文件。</small>
          </div>
        ) : activeDocument ? (
          <>
            <header className={`document-header ${detailsExpanded ? "expanded" : ""}`}>
              <div className="document-title-block">
                <div className="breadcrumbs" title={activeDocument.path}>{activeDocument.path}</div>
                <h1 title={activeDocument.title}>{activeDocument.title}</h1>
              </div>
              <div className="document-actions" data-search-ignore>
                <button onClick={() => { setSourceMode(false); setArticleSearchOpen(true); }} title="文内查找（Ctrl/Cmd+F）">⌕ <span>文内查找</span></button>
                <button className={sourceMode ? "active" : ""} onClick={() => { setSourceMode((value) => !value); setArticleSearchOpen(false); setArticleQuery(""); }} title="查看源 Markdown">&lt;/&gt; <span>{sourceMode ? "阅读视图" : "查看源码"}</span></button>
                <button className="copy-document-link" onClick={() => void copyDocumentLink()} title="复制文章链接">⧉ <span>复制链接</span></button>
                {workspace.root && (
                  <a className="document-vscode" href={vscodeUrl(workspace.root, activeDocument.path)} aria-label="在 VS Code 中打开当前笔记" title="在 VS Code 中打开当前笔记">
                    <span aria-hidden="true">↗</span> VS Code
                  </a>
                )}
                <ExportMenu
                  document={activeDocument}
                  getArticle={() => articleRootRef.current?.querySelector<HTMLElement>(".markdown-body") ?? null}
                  theme={theme}
                  onNotify={showToast}
                  disabled={sourceMode}
                />
                <button className="details-toggle" onClick={() => setDetailsExpanded((value) => !value)} aria-expanded={detailsExpanded} title="显示文章信息">{detailsExpanded ? "⌃" : "⌄"}</button>
              </div>
              {detailsExpanded && (
                <div className="document-meta">
                  <span>{formatRelativeTime(activeDocument.modifiedAt)} 更新</span><span>{Math.max(1, Math.ceil(activeDocument.size / 1024))} KB</span><span>{activeDocument.headings.length} 个标题</span>
                  {activeDocument.tags.map((tag) => <span className="tag" key={tag}>#{tag}</span>)}<span className="readonly-chip">只读</span>
                </div>
              )}
            </header>

            {articleSearchOpen && !sourceMode && (
              <ArticleSearchBar query={articleQuery} onQueryChange={setArticleQuery} current={articleSearch.current} total={articleSearch.total} onNext={articleSearch.next} onPrevious={articleSearch.previous} onClose={() => { setArticleSearchOpen(false); setArticleQuery(""); }} />
            )}

            <div className={`reader-layout ${sourceMode ? "source-mode" : ""}`}>
              <div className="document-scroll" ref={documentScrollRef} onScroll={updateReadingState}>
                <div ref={articleRootRef}>
                  {sourceMode ? (
                    <SourceView source={activeDocument.content} onCopy={() => void copySource()} />
                  ) : (
                    <MarkdownPreview content={activeDocument.body} documentPath={activeDocument.path} onOpenDocument={(path, heading) => void openDocument(path, { heading })} onCopyHeadingLink={(slug, title) => void copyHeadingLink(slug, title)} />
                  )}
                </div>
              </div>
              {!sourceMode && <DocumentOutline headings={activeDocument.headings} activeSlug={activeHeading} onSelect={(slug) => scrollToHeading(slug)} />}
            </div>

            {readingProgress > 8 && <button className="back-to-top" onClick={() => documentScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })} aria-label="返回文章顶部" title="返回顶部">↑</button>}
          </>
        ) : (
          <div className="empty-document"><div>◇</div><p>当前工作区没有 Markdown 笔记</p></div>
        )}
      </main>
      {toast && <div className="toast" role="status">✓ {toast}</div>}
    </div>
  );
}
