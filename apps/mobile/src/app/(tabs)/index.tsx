import { type FeedFilter, type FeedUpdateItem, useWorkspaceData } from "@watchx/client";
import { router, useNavigation } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AccountSheet } from "@/components/account-sheet";
import { color, Avatar, EmptyState } from "@/components/ui";
import { UpdateRow } from "@/components/update-row";
import { useUser } from "@/lib/session";

const FILTERS: { key: FeedFilter; label: string; empty: [string, string] }[] = [
  { key: "all", label: "全部", empty: ["还没有动态", "关注一个主题后，主助手巡检到的新变化会出现在这里。"] },
  { key: "unread", label: "未读", empty: ["没有未读动态", "新的动态出现时会显示在这里。"] },
  { key: "high", label: "重要", empty: ["还没有重要动态", "主助手判断为重要的变化会显示在这里。"] },
];

export default function FeedScreen() {
  const user = useUser();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [accountOpen, setAccountOpen] = useState(false);
  const [pulling, setPulling] = useState(false);
  const data = useWorkspaceData(null, filter);
  const { feed, markRead } = data;
  const items = feed.data?.pages.flatMap((page) => page.updates) ?? [];
  const unread = data.topics.reduce((sum, topic) => sum + topic.unreadCount, 0);
  const list = useRef<FlatList<FeedUpdateItem>>(null);

  const refresh = useCallback(async () => {
    setPulling(true);
    try {
      await data.refresh();
    } finally {
      setPulling(false);
    }
  }, [data.refresh]);

  // Tapping 动态 again, or the current filter, jumps to the newest updates and refreshes, like X.
  const toTop = useCallback(() => {
    list.current?.scrollToOffset({ offset: 0, animated: true });
    void data.refresh();
  }, [data.refresh]);
  const navigation = useNavigation();
  useEffect(() => navigation.addListener("tabPress" as never, () => {
    if (navigation.isFocused()) toTop();
  }), [navigation, toTop]);

  const open = useCallback((item: FeedUpdateItem) => {
    if (!item.isRead) void markRead(item.id).catch(() => undefined);
    router.push({ pathname: "/update/[id]", params: { id: item.id } });
  }, [markRead]);

  const current = FILTERS.find((f) => f.key === filter)!;
  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center border-b border-line pl-4">
        <Avatar name={user.displayName} onPress={() => setAccountOpen(true)} />
        <View accessibilityRole="tablist" accessibilityLabel="筛选动态" className="flex-1 flex-row">
          {FILTERS.map(({ key, label }) => {
            const active = key === filter;
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => (active ? toTop() : setFilter(key))}
                className="h-[52px] flex-1 items-center justify-center"
              >
                <View className="flex-row items-baseline gap-1">
                  <Text className={`text-title ${active ? "font-semibold text-fg" : "text-fg-3"}`}>{label}</Text>
                  {key === "unread" && unread > 0 && (
                    <Text className="text-body-sm font-medium text-signal-600">{unread > 99 ? "99+" : unread}</Text>
                  )}
                </View>
                {active && <View className="absolute bottom-0 h-1 w-12 rounded-full bg-signal-500" />}
              </Pressable>
            );
          })}
        </View>
      </View>

      {data.failed && (
        <View className="flex-row items-center justify-between gap-3 bg-danger-bg px-4 py-2.5">
          <Text className="flex-1 text-body-sm text-danger-fg">刷新失败，请检查网络。</Text>
          <Pressable onPress={() => void data.refresh()} hitSlop={8}>
            <Text className="text-body-sm font-semibold text-danger-fg">重试</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        ref={list}
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <UpdateRow item={item} showTopic onPress={open} />}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} colors={[color.signal]} tintColor={color.signal} />}
        onEndReached={() => { if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError) void feed.fetchNextPage(); }}
        onEndReachedThreshold={1.5}
        ListFooterComponent={
          feed.isFetchingNextPage ? <ActivityIndicator className="py-5" color={color.fg3} />
          : feed.isFetchNextPageError ? (
            <Pressable onPress={() => void feed.fetchNextPage()} className="py-5">
              <Text className="text-center text-body text-signal-600">加载失败，点击重试</Text>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={feed.isLoading ? <ActivityIndicator className="py-16" color={color.fg3} /> : <EmptyState title={current.empty[0]} body={current.empty[1]} />}
      />
      <AccountSheet open={accountOpen} onClose={() => setAccountOpen(false)} />
    </View>
  );
}
