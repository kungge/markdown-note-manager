import { useMemo, useState } from "react";
import type { DocumentSummary } from "./types";
import { vscodeUrl } from "./vscode";

interface TreeNode {
  name: string;
  path: string;
  directories: Map<string, TreeNode>;
  documents: DocumentSummary[];
}

function buildTree(documents: DocumentSummary[]): TreeNode {
  const root: TreeNode = { name: "", path: "", directories: new Map(), documents: [] };
  for (const document of documents) {
    const parts = document.path.split("/");
    parts.pop();
    let current = root;
    for (const part of parts) {
      const childPath = current.path ? `${current.path}/${part}` : part;
      if (!current.directories.has(part)) {
        current.directories.set(part, { name: part, path: childPath, directories: new Map(), documents: [] });
      }
      current = current.directories.get(part)!;
    }
    current.documents.push(document);
  }
  return root;
}

function FolderNode({
  node,
  activePath,
  onOpen,
  workspaceRoot,
}: {
  node: TreeNode;
  activePath: string;
  onOpen: (path: string) => void;
  workspaceRoot: string | null;
}) {
  const [open, setOpen] = useState(node.path.split("/").length < 2);
  const directories = [...node.directories.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  const documents = [...node.documents].sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
  return (
    <li>
      {node.path && (
        <div className="tree-folder-row">
          <button className="tree-folder" onClick={() => setOpen((value) => !value)} title={node.path} aria-expanded={open}>
            <span>{open ? "▾" : "▸"}</span>
            <span>📁</span>
            <span>{node.name}</span>
          </button>
          {workspaceRoot && (
            <a
              className="tree-vscode"
              href={vscodeUrl(workspaceRoot, node.path, true)}
              aria-label={`在 VS Code 中打开目录 ${node.path}`}
              title="在 VS Code 中打开此目录"
            >↗</a>
          )}
        </div>
      )}
      {(open || !node.path) && (
        <ul className={node.path ? "tree-children" : "tree-root"}>
          {directories.map((child) => (
            <FolderNode key={child.path} node={child} activePath={activePath} onOpen={onOpen} workspaceRoot={workspaceRoot} />
          ))}
          {documents.map((document) => (
            <li key={document.path}>
              <button
                className={`tree-document ${activePath === document.path ? "active" : ""}`}
                onClick={() => onOpen(document.path)}
                title={document.path}
              >
                <span>◫</span>
                <span>{document.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function FolderTree({
  documents,
  activePath,
  onOpen,
  workspaceRoot,
}: {
  documents: DocumentSummary[];
  activePath: string;
  onOpen: (path: string) => void;
  workspaceRoot: string | null;
}) {
  const tree = useMemo(() => buildTree(documents), [documents]);
  return (
    <nav className="folder-tree" aria-label="笔记目录">
      <FolderNode node={tree} activePath={activePath} onOpen={onOpen} workspaceRoot={workspaceRoot} />
    </nav>
  );
}
