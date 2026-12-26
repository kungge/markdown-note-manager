export function vscodeUrl(root: string, relativePath = "", directory = false): string {
  const windowsPath = /^[a-z]:[\\/]|^\\\\/i.test(root);
  const portableRoot = windowsPath ? root.replaceAll("\\", "/") : root;
  const absolutePath = relativePath ? `${portableRoot.replace(/\/$/, "")}/${relativePath}` : portableRoot;
  const encodedPath = absolutePath.split("/").map((segment, index) => (
    windowsPath && index === 0 && /^[a-z]:$/i.test(segment) ? segment : encodeURIComponent(segment)
  )).join("/");
  const uriPath = encodedPath.startsWith("/") ? encodedPath : `/${encodedPath}`;
  return `vscode://file${uriPath}${directory && !uriPath.endsWith("/") ? "/" : ""}`;
}
