import { formatCadence, useWorkspaceData } from "@watchx/client";
import { router } from "expo-router";
import { ChevronRight, Plus } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, EmptyState, StatusText, TopicPortrait } from "@/components/ui";

export default function TopicsScreen() {
  const insets = useSafeAreaInsets();
  const data = useWorkspaceData(null, "all");
  const [pulling, setPulling] = useState(false);

  async function refresh() {
    setPulling(true);
    try {
      await data.refresh();
    } finally {
      setPulling(false);
    }
  }

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="h-[52px] flex-row items-center border-b border-line px-gutter">
        <Text className="text-title-lg font-semibold text-fg">关注主题</Text>
        <Text className="ml-2 flex-1 text-body text-fg-3">{data.topics.length}</Text>
        <Pressable
          onPress={() => router.push("/chat")}
          accessibilityLabel="新建主题"
          className="h-9 flex-row items-center gap-1 rounded-full bg-ink px-3.5 active:bg-ink-hover"
        >
          <Plus size={16} color={color.white} />
          <Text className="text-body font-semibold text-white">新主题</Text>
        </Pressable>
      </View>
      {data.pendingProposals.length > 0 && (
        <Pressable onPress={() => router.push("/chat")} className="flex-row items-center gap-2 bg-warning-bg px-gutter py-3 active:opacity-80">
          <View className="size-2 rounded-full bg-warning-dot" />
          <Text className="flex-1 text-body-sm font-medium text-warning-fg">有 {data.pendingProposals.length} 个主题变更等你确认</Text>
          <ChevronRight size={16} color={color.warning} />
        </Pressable>
      )}
      <FlatList
        data={data.topics}
        keyExtractor={(topic) => topic.id}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} colors={[color.signal]} tintColor={color.signal} />}
        renderItem={({ item: topic }) => (
          <Pressable
            onPress={() => router.push({ pathname: "/topic/[id]", params: { id: topic.id } })}
            className="flex-row items-center gap-3 border-b border-line px-gutter py-3.5 active:bg-subtle"
          >
            <TopicPortrait id={topic.id} size={44} />
            <View className="flex-1">
              <Text numberOfLines={1} className="text-title font-semibold text-fg">{topic.title}</Text>
              <View className="mt-0.5 flex-row items-center gap-1.5">
                <StatusText status={topic.status} />
                <Text className="text-body-sm text-fg-3">· {formatCadence(topic.cadenceMinutes)}</Text>
              </View>
            </View>
            {topic.unreadCount > 0 && (
              <View className="min-w-6 items-center rounded-full bg-signal-500 px-1.5 py-0.5">
                <Text className="text-caption font-semibold text-white">{topic.unreadCount > 99 ? "99+" : topic.unreadCount}</Text>
              </View>
            )}
          </Pressable>
        )}
        ListEmptyComponent={
          data.topicsReady ? <EmptyState title="还没有关注的主题" body="点右上角「新主题」，告诉主助手你想持续关注什么。" />
          : <ActivityIndicator className="py-16" color={color.fg3} />
        }
      />
    </View>
  );
}
