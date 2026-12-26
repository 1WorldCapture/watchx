import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { ASK_SUGGESTIONS, type FeedPage, type FeedUpdateItem, sourceHost, type TopicDetailResponse, updateQuestion } from "@watchx/client";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ArrowLeft, Sparkles } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BriefMarkdown } from "@/components/brief-markdown";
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

  function ask(text: string) {
    if (!item || !text.trim()) return;
    setPrompt(updateQuestion(item, text));
    setQuestion("");
    router.navigate("/chat");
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
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
          <View className="px-4 pt-1">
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
            <View className="mt-5 border-t border-line px-4 pt-4">
              <Text className="text-body-sm font-semibold text-fg-2">来源 · {item.sources.length}</Text>
              {item.sources.map((source, index) => (
                <Pressable
                  key={source.url + index}
                  onPress={() => void WebBrowser.openBrowserAsync(source.url)}
                  className="mt-2 flex-row gap-3 rounded-control py-1.5 active:bg-subtle"
                >
                  <Text className="w-5 text-body-sm font-semibold text-fg-3">{index + 1}</Text>
                  <View className="flex-1">
                    <Text numberOfLines={2} className="text-body text-fg">{source.title || source.url}</Text>
                    <Text numberOfLines={1} className="text-body-sm text-fg-3">{sourceHost(source)}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}

          <View className="mt-5 border-y border-line px-4 py-3">
            <View className="flex-row items-start gap-3">
              <View className="size-10 items-center justify-center rounded-full bg-ink">
                <Sparkles size={18} color={color.white} />
              </View>
              <TextInput
                value={question}
                onChangeText={setQuestion}
                multiline
                placeholder="就这条动态问主助手，比如它意味着什么、接下来要盯什么…"
                placeholderTextColor={color.disabled}
                accessibilityLabel="就这条动态问主助手"
                className="min-h-10 flex-1 py-2 text-[15px] leading-6 text-fg"
              />
            </View>
            <View className="mt-2 flex-row flex-wrap items-center gap-2 pl-[52px]">
              {ASK_SUGGESTIONS.map((suggestion) => (
                <Pressable key={suggestion} onPress={() => ask(suggestion)} className="h-8 justify-center rounded-full border border-line-strong px-3 active:bg-subtle">
                  <Text className="text-body-sm text-fg-2">{suggestion}</Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => ask(question)}
                disabled={!question.trim()}
                className={`ml-auto h-9 justify-center rounded-full bg-ink px-4 ${question.trim() ? "" : "opacity-40"}`}
              >
                <Text className="text-body font-semibold text-white">提问</Text>
              </Pressable>
            </View>
          </View>
          <Text className="px-4 py-3 text-caption text-fg-3">提问会带上这条动态，在主助手对话里继续。</Text>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}
