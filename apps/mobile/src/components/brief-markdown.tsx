import { parseBrief } from "@watchx/client";
import type { UpdateSource } from "@watchx/shared";
import * as WebBrowser from "expo-web-browser";
import type { BlockContent, DefinitionContent, ListItem, PhrasingContent, Root, RootContent, Table } from "mdast";
import { Fragment, type ReactNode, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";

const MONO = { fontFamily: "monospace" };

function open(url: string) {
  void WebBrowser.openBrowserAsync(url);
}

function inline(nodes: PhrasingContent[]): ReactNode {
  return nodes.map((node, index) => <Fragment key={index}>{phrase(node)}</Fragment>);
}

function phrase(node: PhrasingContent): ReactNode {
  switch (node.type) {
    case "text":
      return node.value;
    case "strong":
      return <Text className="font-semibold text-fg">{inline(node.children)}</Text>;
    case "emphasis":
      return <Text className="italic">{inline(node.children)}</Text>;
    case "delete":
      return <Text className="line-through">{inline(node.children)}</Text>;
    case "inlineCode":
      return <Text className="bg-muted text-body-sm" style={MONO}>{` ${node.value} `}</Text>;
    case "break":
      return "\n";
    case "link":
      if ((node.data as { citation?: boolean } | undefined)?.citation) {
        return (
          <Text onPress={() => open(node.url)} className="bg-muted text-[11px] font-semibold text-fg-2" accessibilityRole="link">
            {` ${node.children.map((child) => (child.type === "text" ? child.value : "")).join("")} `}
          </Text>
        );
      }
      return <Text onPress={() => open(node.url)} className="text-signal-700 underline" accessibilityRole="link">{inline(node.children)}</Text>;
    // Don't load third-party images from generated briefs.
    case "image":
      return node.alt ?? "";
    case "html":
    case "imageReference":
    case "footnoteReference":
      return null;
    default:
      return "children" in node ? inline(node.children as PhrasingContent[]) : null;
  }
}

function ListBlock({ ordered, start, items }: { ordered: boolean; start: number; items: ListItem[] }) {
  return (
    <View className="gap-1">
      {items.map((item, index) => (
        <View key={index} className="flex-row">
          <Text className="w-5 text-[15px] leading-6 text-fg-3">
            {item.checked != null ? (item.checked ? "☑" : "☐") : ordered ? `${start + index}.` : "•"}
          </Text>
          <View className="flex-1 gap-2">{blocks(item.children)}</View>
        </View>
      ))}
    </View>
  );
}

function TableBlock({ table }: { table: Table }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View className="border-l border-t border-line">
        {table.children.map((row, rowIndex) => (
          <View key={rowIndex} className={`flex-row ${rowIndex === 0 ? "bg-subtle" : ""}`}>
            {row.children.map((cell, cellIndex) => (
              <View key={cellIndex} className="w-32 border-b border-r border-line px-2 py-1">
                <Text className={`text-body-sm text-fg ${rowIndex === 0 ? "font-semibold" : ""}`}>{inline(cell.children)}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function block(node: RootContent | BlockContent | DefinitionContent, first: boolean): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <Text className="text-[15px] leading-6 text-fg">{inline(node.children)}</Text>;
    case "heading":
      return <Text className={`text-[15px] font-semibold leading-6 text-fg ${first ? "" : "mt-2"}`}>{inline(node.children)}</Text>;
    case "list":
      return <ListBlock ordered={Boolean(node.ordered)} start={node.start ?? 1} items={node.children} />;
    case "blockquote":
      return <View className="gap-2 border-l-2 border-line-strong pl-3">{blocks(node.children)}</View>;
    case "code":
      return (
        <ScrollView horizontal className="rounded-control bg-subtle" contentContainerClassName="p-3">
          <Text className="text-body-sm text-fg" style={MONO}>{node.value}</Text>
        </ScrollView>
      );
    case "thematicBreak":
      return <View className="h-px bg-line" />;
    case "table":
      return <TableBlock table={node} />;
    default:
      return null;
  }
}

function blocks(nodes: (RootContent | BlockContent | DefinitionContent)[]): ReactNode {
  return nodes.map((node, index) => <Fragment key={index}>{block(node, index === 0)}</Fragment>);
}

/** Renders a brief from the same Markdown tree the web renders, as native text and views. */
export function BriefMarkdown({ markdown, sources }: { markdown: string; sources: UpdateSource[] }) {
  const tree: Root = useMemo(() => parseBrief(markdown, sources), [markdown, sources]);
  return <View className="gap-2">{blocks(tree.children)}</View>;
}

/** Assistant replies: same renderer, no sources to cite. */
export function ChatMarkdown({ markdown }: { markdown: string }) {
  return <BriefMarkdown markdown={markdown} sources={NO_SOURCES} />;
}

const NO_SOURCES: UpdateSource[] = [];
