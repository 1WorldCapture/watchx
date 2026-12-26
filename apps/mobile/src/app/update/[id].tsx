import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { ASK_SUGGESTIONS, type FeedPage, type FeedUpdateItem, sourceHost, type TopicDetailResponse, updateQuestion } from "@watchx/client";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ArrowLeft, ChevronDown, ChevronUp, Link2 } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BriefMarkdown } from "@/components/brief-markdown";
import { Composer } from "@/components/composer";
import { color, EmptyState, TopicPortrait } from "@/components/ui";
import { UpdateMeta } from "@/components/update-row";
import { useHandoff } from "@/lib/handoff";

/** Updates never change after they're written, so the copy already loaded by a list is the update. */
function useCachedUpdate(id: string): FeedUpdateItem | undefined {
  const client = useQueryClient();
  for (const [, data] of client.getQueriesData<InfiniteData<FeedPage>>({ queryKey: ["workspace", "content", "feed"] })) {
    const found = data?.pages.flatMap((page) => page.updates).find((item) => item.id === id);
    if (found) return found;
  }
  for (const [, data] of client.getQueriesData<TopicDetailResponse>({ queryKey: ["workspace", "content", "detail"] })) {
    const found = data?.updates.find((item) => item.id === id);
    if (found) return { ...found, topicTitle: found.topicTitle ?? data?.topic.title };
  }
  return undefined;
}

export default function UpdateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useCachedUpdate(id);
  const insets = useSafeAreaInsets();
  const { setPrompt } = useHandoff();
  const [question, setQuestion] = useState("");
  const [sourcesOpen, setSourcesOpen] = useState(false);

  function ask(text: string) {
    if (!item || !text.trim()) return;
    setPrompt(updateQuestion(item, text));
    setQuestion("");
    router.push("/chat");
  }

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="h-[52px] flex-row items-center gap-4 px-2">
        <Pressable onPress={() => router.back()} accessibilityLabel="返回" hitSlop={8} className="size-11 items-center justify-center rounded-full active:bg-subtle">
          <ArrowLeft size={22} color={color.fg} />
        </Pressable>
        <Text className="text-title font-semibold text-fg">动态</Text>
      </View>

      {!item ? (
        <EmptyState title="找不到这条动态" body="返回列表刷新后再打开。" />
      ) : (
        <>
          <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 24 }}>
            <View className="px-gutter pt-1">
              <View className="flex-row items-center gap-3">
                <TopicPortrait id={item.topicId} />
                <View className="flex-1">
                  <UpdateMeta item={{ ...item, isRead: true }} showTopic />
                </View>
              </View>
              <Text className="mt-3 text-title-lg font-semibold text-fg">{item.title}</Text>
              <View className="mt-3">
                <BriefMarkdown markdown={item.summaryMd} sources={item.sources} />
              </View>
            </View>

            {item.sources.length > 0 && (
              // Briefs can cite many sources; keep the list folded until the reader asks for it.
              <View className="mx-gutter mt-6 overflow-hidden rounded-card border border-line">
                <Pressable
                  onPress={() => setSourcesOpen(!sourcesOpen)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: sourcesOpen }}
                  className="min-h-12 flex-row items-center gap-2 px-3 active:bg-subtle"
                >
                  <Link2 size={16} color={color.fg3} />
                  <Text className="flex-1 text-body-sm font-semibold text-fg-2">来源 · {item.sources.length}</Text>
                  {sourcesOpen ? <ChevronUp size={18} color={color.fg3} /> : <ChevronDown size={18} color={color.fg3} />}
                </Pressable>
                {sourcesOpen && item.sources.map((source, index) => (
                  <Pressable
                    key={source.url + index}
                    onPress={() => void WebBrowser.openBrowserAsync(source.url)}
                    className="flex-row gap-3 border-t border-line px-3 py-2.5 active:bg-subtle"
                  >
                    <Text className="w-4 text-body-sm font-semibold text-fg-3">{index + 1}</Text>
                    <View className="flex-1">
                      <Text numberOfLines={2} className="text-body text-fg">{source.title || source.url}</Text>
                      <Text numberOfLines={1} className="text-body-sm text-fg-3">{sourceHost(source)}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
          </ScrollView>

          <View style={{ paddingBottom: insets.bottom + 8 }}>
            <Composer
              value={question}
              onChange={setQuestion}
              onSend={ask}
              placeholder="就这条动态问主助手…"
              suggestions={ASK_SUGGESTIONS.map((text) => ({ label: text, message: text }))}
              context={`引用动态：${item.title}`}
            />
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}
