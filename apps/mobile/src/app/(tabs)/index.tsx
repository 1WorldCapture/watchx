import { type FeedFilter, type FeedUpdateItem, useWorkspaceData } from "@watchx/client";
import { router, useNavigation } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, FlatList, Pressable, RefreshControl, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, EmptyState } from "@/components/ui";
import { UpdateRow } from "@/components/update-row";

const FILTERS: { key: FeedFilter; label: string; empty: [string, string] }[] = [
  { key: "all", label: "全部", empty: ["还没有动态", "关注一个主题后，主助手巡检到的新变化会出现在这里。"] },
  { key: "unread", label: "未读", empty: ["没有未读动态", "新的动态出现时会显示在这里。"] },
  { key: "high", label: "重要", empty: ["还没有重要动态", "主助手判断为重要的变化会显示在这里。"] },
];
const INDICATOR_WIDTH = 48;

/**
 * The timeline, one page per filter. Swiping sideways or tapping a filter moves between pages, like X's
 * timelines; a page loads its updates the first time it is shown.
 */
export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [shown, setShown] = useState<FeedFilter[]>(["all"]);
  const data = useWorkspaceData(null, filter);
  const unread = data.topics.reduce((sum, topic) => sum + topic.unreadCount, 0);
  const pager = useRef<FlatList<(typeof FILTERS)[number]>>(null);
  const lists = useRef(new Map<FeedFilter, FlatList<FeedUpdateItem>>());
  const scrollX = useRef(new Animated.Value(0)).current;

  const show = useCallback((key: FeedFilter) => {
    setFilter(key);
    setShown((keys) => (keys.includes(key) ? keys : [...keys, key]));
  }, []);

  // Tapping 动态 again, or the current filter, jumps to the newest updates and refreshes, like X.
  const toTop = useCallback(() => {
    lists.current.get(filter)?.scrollToOffset({ offset: 0, animated: true });
    void data.refresh();
  }, [filter, data.refresh]);
  const navigation = useNavigation();
  useEffect(() => navigation.addListener("tabPress" as never, () => {
    if (navigation.isFocused()) toTop();
  }), [navigation, toTop]);

  const tabWidth = width / FILTERS.length;
  const indicatorX = Animated.add(Animated.divide(scrollX, FILTERS.length), (tabWidth - INDICATOR_WIDTH) / 2);
  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View accessibilityRole="tablist" accessibilityLabel="筛选动态" className="flex-row border-b border-line">
        {FILTERS.map(({ key, label }, index) => {
          const active = key === filter;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (active) return toTop();
                show(key);
                pager.current?.scrollToIndex({ index, animated: true });
              }}
              className="h-[52px] flex-1 items-center justify-center"
            >
              <View className="flex-row items-baseline gap-1">
                <Text className={`text-title ${active ? "font-semibold text-fg" : "text-fg-3"}`}>{label}</Text>
                {key === "unread" && unread > 0 && (
                  <Text className="text-body-sm font-medium text-signal-600">{unread > 99 ? "99+" : unread}</Text>
                )}
              </View>
            </Pressable>
          );
        })}
        <Animated.View
          className="absolute bottom-0 left-0 h-1 rounded-full bg-signal-500"
          style={{ width: INDICATOR_WIDTH, transform: [{ translateX: indicatorX }] }}
        />
      </View>

      {data.failed && (
        <View className="flex-row items-center justify-between gap-3 bg-danger-bg px-gutter py-2.5">
          <Text className="flex-1 text-body-sm text-danger-fg">刷新失败，请检查网络。</Text>
          <Pressable onPress={() => void data.refresh()} hitSlop={8}>
            <Text className="text-body-sm font-semibold text-danger-fg">重试</Text>
          </Pressable>
        </View>
      )}

      <Animated.FlatList
        ref={pager}
        data={FILTERS}
        extraData={shown}
        keyExtractor={(page) => page.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
        onMomentumScrollEnd={(event) => show(FILTERS[Math.round(event.nativeEvent.contentOffset.x / width)]?.key ?? filter)}
        renderItem={({ item: page }) => (
          <View style={{ width }}>
            {shown.includes(page.key) ? (
              <FeedPage
                filter={page.key}
                empty={page.empty}
                listRef={(list) => { if (list) lists.current.set(page.key, list); else lists.current.delete(page.key); }}
              />
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

function FeedPage({ filter, empty, listRef }: {
  filter: FeedFilter;
  empty: [string, string];
  listRef: (list: FlatList<FeedUpdateItem> | null) => void;
}) {
  const data = useWorkspaceData(null, filter);
  const { feed, markRead } = data;
  const items = feed.data?.pages.flatMap((page) => page.updates) ?? [];
  const [pulling, setPulling] = useState(false);

  const refresh = useCallback(async () => {
    setPulling(true);
    try {
      await data.refresh();
    } finally {
      setPulling(false);
    }
  }, [data.refresh]);

  const open = useCallback((item: FeedUpdateItem) => {
    if (!item.isRead) void markRead(item.id).catch(() => undefined);
    router.push({ pathname: "/update/[id]", params: { id: item.id } });
  }, [markRead]);

  return (
    <FlatList
      ref={listRef}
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
      ListEmptyComponent={feed.isLoading ? <ActivityIndicator className="py-16" color={color.fg3} /> : <EmptyState title={empty[0]} body={empty[1]} />}
    />
  );
}
