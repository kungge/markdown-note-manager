import type { ReactNode } from "react";
import type { SearchMatch } from "./types";

export function SearchMatchText({ text, matches = [] }: { text: string; matches?: SearchMatch[] }) {
  if (matches.length === 0) return text;

  const parts: ReactNode[] = [];
  let offset = 0;
  for (const { start, end } of matches) {
    parts.push(text.slice(offset, start));
    parts.push(<mark className="search-match" key={start}>{text.slice(start, end)}</mark>);
    offset = end;
  }
  parts.push(text.slice(offset));
  return <>{parts}</>;
}
