import type { UpdateSource } from "@watchx/shared";
import type { Root } from "mdast";
import { findAndReplace } from "mdast-util-find-and-replace";
import { toString } from "mdast-util-to-string";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Turns "[2]" in a brief into a link to its second source. Leaves code and Markdown links alone. */
export function remarkCitations(sources: UpdateSource[]) {
  return (tree: Root) => {
    findAndReplace(
      tree,
      [/\[(\d+)\]/g, (_, index: string) => {
        const source = sources[Number(index) - 1];
        if (!source) return false;
        return {
          type: "link",
          url: source.url,
          title: source.title,
          data: { citation: true, hProperties: { className: ["brief-citation"] } },
          children: [{ type: "text", value: index }],
        };
      }],
      { ignore: ["link", "linkReference"] },
    );
  };
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkCjkFriendly);

/** Parses a brief the same way the web renders it, with citations resolved to their sources. */
export function parseBrief(markdown: string, sources: UpdateSource[]): Root {
  const tree = parser.runSync(parser.parse(markdown)) as Root;
  remarkCitations(sources)(tree);
  return tree;
}

/**
 * Plain-text preview of a brief's opening prose. Briefs often open with a heading, a bold label
 * such as "**时间线**", or a sentence ending in "：" that introduces a list, so keep reading past those.
 */
export function briefPreview(markdown: string, sources: UpdateSource[]): string {
  const tree = parser.runSync(parser.parse(markdown)) as Root;
  findAndReplace(tree, [/\s*\[(\d+)\]/g, (_, index: string) => sources[Number(index) - 1] ? "" : false],
    { ignore: ["link", "linkReference"] });
  const parts: string[] = [];
  for (const node of tree.children) {
    if (parts.join("").length > 200) break;
    if (node.type === "paragraph") {
      const label = node.children.every((child) => child.type === "strong" || (child.type === "text" && !child.value.trim()));
      if (!label) parts.push(toString(node, { includeHtml: false }));
    } else if (node.type === "list") {
      parts.push(...node.children.map((item) => toString(item, { includeHtml: false })));
    } else if (node.type === "blockquote") {
      parts.push(toString(node, { includeHtml: false }));
    }
  }
  return parts.join(" ");
}

export function sourceHost(src: UpdateSource): string {
  try {
    return new URL(src.url).hostname.replace(/^www\./, "");
  } catch {
    return src.siteName ?? src.url;
  }
}
