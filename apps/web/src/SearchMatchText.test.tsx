import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SearchMatchText } from "./SearchMatchText";

describe("SearchMatchText", () => {
  it("renders highlighted and surrounding content as text", () => {
    const html = renderToStaticMarkup(
      <SearchMatchText text="前文 <script> & 后文" matches={[{ start: 3, end: 11 }]} />,
    );
    expect(html).toBe('前文 <mark class="search-match">&lt;script&gt;</mark> &amp; 后文');
  });

  it("renders a result with no match metadata as plain text", () => {
    expect(renderToStaticMarkup(<SearchMatchText text="只有筛选条件" />)).toBe("只有筛选条件");
  });
});
