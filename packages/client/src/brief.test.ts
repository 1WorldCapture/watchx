import type { Link } from "mdast";
import { visit } from "unist-util-visit";
import { expect, it } from "vitest";
import { briefPreview, parseBrief } from "./brief";

const sources = [
  { url: "https://x.com/a/status/1", title: "First" },
  { url: "https://example.org/two", title: "Second" },
];

it("resolves only citations that name a source, outside code and links", () => {
  const tree = parseBrief("见 [2] 和 [9]，代码 `a[1]`，[追踪站 [1]](https://example.org/status)。", sources);
  const links: Link[] = [];
  visit(tree, "link", (node: Link) => { links.push(node); });

  expect(links.map((link) => [link.url, (link.data as { citation?: boolean } | undefined)?.citation ?? false])).toEqual([
    ["https://example.org/two", true],
    ["https://example.org/status", false],
  ]);
});

it("previews the prose after a heading and a bold label", () => {
  expect(briefPreview("## 标题\n\n**时间线（UTC）**\n\n- 第一条 [1]\n- 第二条", sources)).toBe("第一条 第二条");
});
