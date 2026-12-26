import { type InfiniteData, skipToken, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import {
  type ChatSnapshot,
  type FeedFilter,
  type FeedPage,
  confirmTopicProposal,
  fetchChatSnapshot,
  fetchFeedUpdates,
  fetchTopicDetail,
  fetchTopics,
  fetchUsageSummary,
  markUpdateAsRead,
  rejectTopicProposal,
  triggerTopicRun,
  updateTopicStatus,
} from "./api";

const content = ["workspace", "content"] as const;
const feedKey = [...content, "feed"] as const;
const chatKey = ["chat"] as const;

export function useWorkspaceData(topicId: string | null, filter: FeedFilter) {
  const client = useQueryClient();
  const topics = useQuery({ queryKey: [...content, "topics"], queryFn: ({ signal }) => fetchTopics(signal) });
  const feed = useInfiniteQuery({
    queryKey: [...feedKey, filter],
    initialPageParam: null as FeedPage["nextCursor"],
    queryFn: ({ pageParam, signal }) => fetchFeedUpdates(filter, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
    gcTime: filter === "unread" ? 0 : undefined,
  });
  const usage = useQuery({ queryKey: ["workspace", "usage"], queryFn: ({ signal }) => fetchUsageSummary(signal) });
  const chat = useQuery({ queryKey: chatKey, queryFn: ({ signal }) => fetchChatSnapshot(signal) });
  const detail = useQuery({
    queryKey: [...content, "detail", topicId],
    queryFn: topicId ? ({ signal }) => fetchTopicDetail(topicId, signal) : skipToken,
  });

  const running = detail.data?.runs.some((run) => run.status === "running" || run.status === "queued");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      // Don't restart slow requests or fetch the entire chat transcript on every tick.
      void client.refetchQueries({ queryKey: ["workspace"], type: "active" }, { cancelRefetch: false });
    }, 3_000);
    return () => clearInterval(timer);
  }, [client, running]);

  const syncProposals = useCallback((pendingProposals: ChatSnapshot["pendingProposals"], configured?: boolean) => {
    // A live AG-UI snapshot supersedes any history request already in flight.
    void client.cancelQueries({ queryKey: chatKey });
    client.setQueryData<ChatSnapshot>(chatKey, (prev) => ({
      pendingProposals,
      llmConfigured: configured ?? prev?.llmConfigured ?? true,
    }));
  }, [client]);

  const removeProposal = useCallback((id: string) => {
    void client.cancelQueries({ queryKey: chatKey });
    client.setQueryData<ChatSnapshot>(chatKey, (prev) => prev && ({
      ...prev, pendingProposals: prev.pendingProposals.filter((item) => item.id !== id),
    }));
  }, [client]);

  const refreshWorkspace = useCallback(() => client.invalidateQueries({ queryKey: ["workspace"] }), [client]);
  const refresh = useCallback(() => client.invalidateQueries(), [client]);
  const confirmProposal = useCallback(async (id: string, runNow: boolean) => {
    const result = await confirmTopicProposal(id, { runNow });
    removeProposal(id);
    await refreshWorkspace();
    return result;
  }, [refreshWorkspace, removeProposal]);

  const rejectProposal = useCallback(async (id: string) => {
    await rejectTopicProposal(id);
    removeProposal(id);
  }, [removeProposal]);

  async function runTopic(id: string) {
    const result = await triggerTopicRun(id);
    await refreshWorkspace();
    return result.summary;
  }

  async function changeStatus(id: string, status: Parameters<typeof updateTopicStatus>[1]) {
    await updateTopicStatus(id, status);
    await client.invalidateQueries({ queryKey: content });
  }

  const markRead = useCallback(async (id: string) => {
    await markUpdateAsRead(id);
    // Keep the open brief in place even when viewing unread updates.
    client.setQueriesData<InfiniteData<FeedPage>>({ queryKey: feedKey }, (data) => data && ({
      ...data,
      pages: data.pages.map((page) => ({
        ...page, updates: page.updates.map((item) => item.id === id ? { ...item, isRead: true } : item),
      })),
    }));
    await Promise.all([
      client.invalidateQueries({ queryKey: [...content, "topics"] }),
      client.invalidateQueries({ queryKey: [...content, "detail"] }),
    ]);
  }, [client]);

  const queries = [topics, usage, chat, detail];
  return {
    topics: topics.data ?? [],
    topicsReady: topics.data !== undefined,
    feed,
    usage: usage.data ?? null,
    pendingProposals: chat.data?.pendingProposals ?? [],
    llmConfigured: chat.data?.llmConfigured ?? true,
    topicDetail: detail.data ?? null,
    loadingTopicDetail: detail.isLoading,
    refreshing: queries.some((query) => query.isFetching) || (feed.isFetching && !feed.isFetchingNextPage),
    failed: queries.some((query) => query.isError) || (feed.isError && !feed.isFetchNextPageError),
    refresh,
    syncProposals, onRunFinished: refreshWorkspace, confirmProposal, rejectProposal,
    runTopic, changeStatus, markRead,
  };
}
