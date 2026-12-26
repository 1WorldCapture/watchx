import { briefPreview, type FeedUpdateItem, formatRelativeTime, sourceHost } from "@watchx/client";
import { Flame, Link2 } from "lucide-react-native";
import { memo, useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { color, TopicPortrait } from "./ui";

export function UpdateMeta({ item, showTopic }: { item: FeedUpdateItem; showTopic: boolean }) {
  return (
    <View className="flex-row items-center gap-1.5">
      {showTopic && (
        <>
          <Text numberOfLines={1} className="shrink text-[15px] font-semibold text-fg">{item.topicTitle}</Text>
          <Text className="shrink-0 text-body-sm text-fg-3">·</Text>
        </>
      )}
      <Text numberOfLines={1} className="shrink-0 text-body-sm text-fg-3">{formatRelativeTime(item.createdAt)}</Text>
      {!item.isRead && <View accessibilityLabel="未读" className="size-2 rounded-full bg-signal-500" />}
      {item.importance === "high" && (
        <View className="ml-auto shrink-0 flex-row items-center gap-0.5">
          <Flame size={14} color={color.hot} fill={color.hot} />
          <Text className="text-caption font-medium text-hot-fg">重要</Text>
        </View>
      )}
    </View>
  );
}

/** One update in the timeline: topic, time, title, the opening prose, and where it came from. */
export const UpdateRow = memo(function UpdateRow({ item, showTopic, onPress }: {
  item: FeedUpdateItem;
  showTopic: boolean;
  onPress: (item: FeedUpdateItem) => void;
}) {
  const preview = useMemo(() => briefPreview(item.summaryMd, item.sources), [item.summaryMd, item.sources]);
  const firstSource = item.sources[0];
  return (
    <Pressable
      onPress={() => onPress(item)}
      accessibilityRole="button"
      className="flex-row gap-3 border-b border-line bg-surface px-4 pb-3 pt-3.5 active:bg-subtle"
    >
      {showTopic && <TopicPortrait id={item.topicId} />}
      <View className="flex-1">
        <UpdateMeta item={item} showTopic={showTopic} />
        <Text className="mt-1 text-title font-semibold text-fg">{item.title}</Text>
        {preview ? <Text numberOfLines={4} className="mt-1 text-[15px] leading-6 text-fg-2">{preview}</Text> : null}
        {firstSource && (
          <View className="mt-2 flex-row items-center gap-1">
            <Link2 size={16} color={color.fg3} />
            <Text numberOfLines={1} className="shrink text-body-sm text-fg-3">{sourceHost(firstSource)}</Text>
            {item.sources.length > 1 && <Text className="text-body-sm text-fg-3">等 {item.sources.length} 个来源</Text>}
          </View>
        )}
      </View>
    </Pressable>
  );
});
