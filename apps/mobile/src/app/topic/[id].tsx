import { type FeedUpdateItem, formatCadence, useWorkspaceData } from "@watchx/client";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Pause, Play, RefreshCw } from "lucide-react-native";
import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, EmptyState, PillButton, TopicPortrait, TopicStatusBadge } from "@/components/ui";
import { UpdateRow } from "@/components/update-row";

export default function TopicScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const data = useWorkspaceData(id, "all");
  const detail = data.topicDetail?.topic.id === id ? data.topicDetail : null;
  const [busy, setBusy] = useState<"run" | "status" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const running = detail?.runs.some((run) => run.status === "running" || run.status === "queued") ?? false;

  async function act(kind: "run" | "status") {
    if (!detail) return;
    setBusy(kind);
    setNotice(null);
    try {
      if (kind === "run") setNotice(await data.runTopic(detail.topic.id));
      else await data.changeStatus(detail.topic.id, detail.topic.status === "active" ? "paused" : "active");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      setBusy(null);
    }
  }

  const { markRead } = data;
  const open = useCallback((item: FeedUpdateItem) => {
    if (!item.isRead) void markRead(item.id).catch(() => undefined);
    router.push({ pathname: "/update/[id]", params: { id: item.id } });
  }, [markRead]);

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="h-[52px] flex-row items-center gap-4 px-2">
        <Pressable onPress={() => router.back()} accessibilityLabel="返回" hitSlop={8} className="size-11 items-center justify-center rounded-full active:bg-subtle">
          <ArrowLeft size={22} color={color.fg} />
        </Pressable>
        <Text numberOfLines={1} className="flex-1 text-title font-semibold text-fg">{detail?.topic.title ?? "主题"}</Text>
      </View>
      {!detail ? (
        data.loadingTopicDetail ? <ActivityIndicator className="py-16" color={color.fg3} /> : <EmptyState title="无法读取这个主题" body="返回后重试。" />
      ) : (
        <FlatList
          data={detail.updates}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <UpdateRow item={item} showTopic={false} onPress={open} />}
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          ListHeaderComponent={
            <View className="border-b border-line px-gutter pb-4">
              <View className="flex-row items-center gap-3">
                <TopicPortrait id={detail.topic.id} size={56} />
                <View className="flex-1 gap-1">
                  <TopicStatusBadge status={detail.topic.status} />
                  <Text className="text-body-sm text-fg-3">{formatCadence(detail.topic.cadenceMinutes)}巡检 · 规则第 {detail.topic.currentSpecVersion} 版</Text>
                </View>
              </View>
              {detail.spec && <Text className="mt-3 text-body text-fg-2">{detail.spec.goal}</Text>}
              {detail.state?.knownSummary ? (
                <View className="mt-3 rounded-control bg-subtle px-3 py-2.5">
                  <Text className="text-body-sm font-semibold text-fg">已知进展</Text>
                  <Text className="mt-1 text-body-sm text-fg-2">{detail.state.knownSummary}</Text>
                </View>
              ) : null}
              {(detail.topic.status === "active" || detail.topic.status === "paused") && (
                <View className="mt-4 flex-row gap-2">
                  <PillButton
                    label={running ? "巡检中…" : "立即巡检"}
                    variant="primary"
                    disabled={busy !== null || running}
                    onPress={() => void act("run")}
                    icon={busy === "run" || running ? <ActivityIndicator size="small" color={color.white} /> : <RefreshCw size={16} color={color.white} />}
                  />
                  <PillButton
                    label={detail.topic.status === "active" ? "暂停" : "恢复"}
                    disabled={busy !== null}
                    onPress={() => void act("status")}
                    icon={detail.topic.status === "active" ? <Pause size={16} color={color.fg} /> : <Play size={16} color={color.fg} />}
                  />
                </View>
              )}
              {notice && <Text className="mt-3 text-body-sm text-fg-2">{notice}</Text>}
            </View>
          }
          ListEmptyComponent={<EmptyState title="还没有动态" body="巡检发现新变化后会出现在这里。" />}
        />
      )}
    </View>
  );
}
