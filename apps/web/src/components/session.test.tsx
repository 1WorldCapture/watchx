import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RUNTIME_CONFIG_KEYS } from "@watchx/shared";
import { afterEach, expect, it, vi } from "vitest";
import { AdminConsole } from "./admin-console";
import { WorkspaceShell } from "./workspace-shell";

vi.mock("./master-chat-pane", () => ({
  MasterChatPane: ({ prompt }: { prompt: string | null }) => prompt && <p data-testid="chat-prompt">{prompt}</p>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const user = { id: "u1", displayName: "Demo", email: "admin@example.com", isAdmin: true };
const topics = ["Alpha", "Beta"].map((title, index) => ({
  title, id: title, status: "active", cadenceMinutes: 60, currentSpecVersion: 1, unreadCount: index ? 3 : 51,
}));

function mockApi(overrides: Record<string, (init: RequestInit) => Response | Promise<Response>>) {
  const routes: typeof overrides = {
    "/api/auth/me": () => Response.json({ user }),
    "/api/topics": () => Response.json({ topics }),
    "/api/updates": () => Response.json({ updates: [] }),
    "/api/usage/summary": () => Response.json({ usage: { totalCredits: 1.5 } }),
    "/api/chat/history": () => Response.json({ pendingProposals: [], llmConfigured: true }),
    ...overrides,
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const respond = routes[url];
    if (!respond) throw new Error(`Unexpected request: ${url}`);
    return respond(init);
  });
}

it("keeps the selected topic's rule and brief when an earlier response arrives late", async () => {
  let resolveAlpha!: (response: Response) => void;
  const alpha = new Promise<Response>((resolve) => { resolveAlpha = resolve; });
  function detail(topic: (typeof topics)[number]) {
    return Response.json({
      topic, runs: [],
      spec: { goal: `${topic.id} rule`, entities: [], keywords: [], exclusions: [] },
      updates: [{ id: topic.id, title: `${topic.id} brief`, sources: [], summaryMd: "News", createdAt: "2026-01-01" }],
    });
  }
  mockApi({ "/api/topics/Alpha": () => alpha, "/api/topics/Beta": () => detail(topics[1]!) });
  render(<WorkspaceShell />);
  fireEvent.click(await screen.findByText("Alpha"));
  await screen.findByLabelText("正在加载");
  fireEvent.click(screen.getByText("Beta"));
  await screen.findByText("Beta brief");
  await act(async () => { resolveAlpha(detail(topics[0]!)); });
  expect(screen.getByText("Beta rule")).toBeTruthy();
  expect(screen.getByRole("article").textContent).toContain("Beta brief");
});

it("opens a brief on its own page, marks it read, links only citations, and asks the agent about it", async () => {
  const update = {
    id: "brief", topicId: "Alpha", topicTitle: "Alpha", title: "巡检简报", createdAt: "2026-12-25", isRead: false,
    sources: [{ title: "来源", url: "https://example.org/source" }],
    summaryMd: [
      "## 到账状态",
      "**时间线**",
      "请等待后续消息 [1]：",
      "- 运行 `search[1]`\n- [追踪站 [1]](https://example.org/status) [2]",
      "| 时间 | 状态 |\n| --- | --- |\n| 21:00 | 待确认 |",
    ].join("\n\n"),
  };
  mockApi({
    "/api/updates": () => Response.json({ updates: [update] }),
    "/api/updates/brief/read": ({ method }) => {
      update.isRead = method === "PATCH";
      return Response.json({ ok: update.isRead });
    },
  });
  render(<WorkspaceShell />);
  fireEvent.click(await screen.findByRole("button", { name: /最新动态/ }));
  const card = await screen.findByRole("button", { name: /巡检简报/ });
  expect(screen.getByLabelText("未读")).toBeTruthy();
  // The preview skips the heading and the bold label, and reads on past the sentence that introduces the list.
  expect(card.textContent).toContain("请等待后续消息： 运行 search[1] 追踪站 [1] [2]");
  expect(card.textContent).not.toContain("到账状态");
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(card);
  await screen.findByRole("heading", { name: "到账状态" });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("巡检简报");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("code").textContent).toBe("search[1]");
  expect(screen.getByRole("link", { name: "1" }).getAttribute("href")).toBe("https://example.org/source");
  expect(screen.getByRole("link", { name: "追踪站 [1]" }).getAttribute("href")).toBe("https://example.org/status");
  expect(screen.getByRole("article").textContent).toContain("[2]");
  expect(screen.getByRole("cell", { name: "待确认" })).toBeTruthy();
  // The source list stays folded until asked for.
  expect(screen.queryByRole("link", { name: /example\.org/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "来源 · 1" }));
  expect(screen.getByRole("link", { name: /example\.org/ }).getAttribute("href")).toBe("https://example.org/source");
  await waitFor(() => expect(update.isRead).toBe(true));

  fireEvent.click(screen.getByRole("button", { name: "返回" }));
  expect(screen.queryByRole("table")).toBeNull();
  await waitFor(() => expect(screen.queryByLabelText("未读")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: /巡检简报/ }));
  fireEvent.change(await screen.findByLabelText("就这条动态问主助手"), { target: { value: "接下来怎么跟进？" } });
  fireEvent.click(screen.getByRole("button", { name: "提问" }));
  const prompt = await screen.findByTestId("chat-prompt");
  expect(prompt.textContent).toContain("「Alpha」的动态「巡检简报」");
  expect(prompt.textContent).toContain("动态 ID：brief");
  expect(prompt.textContent).toMatch(/接下来怎么跟进？$/);
});

it("keeps an unread brief open until the reader leaves the filter", async () => {
  const brief = { id: "older", topicId: "Alpha", title: "较早的动态", summaryMd: "正文", sources: [], createdAt: "2026-01-01", isRead: false };
  mockApi({
    "/api/updates?filter=unread": () => Response.json({ updates: brief.isRead ? [] : [brief], nextCursor: null }),
    "/api/updates/older/read": () => {
      brief.isRead = true;
      return Response.json({ ok: true });
    },
  });
  render(<WorkspaceShell />);
  fireEvent.click(await screen.findByRole("button", { name: /最新动态/ }));
  fireEvent.click(screen.getByRole("button", { name: /^未读/ }));
  fireEvent.click(await screen.findByText(brief.title));
  await waitFor(() => expect(brief.isRead).toBe(true));
  fireEvent.click(await screen.findByRole("button", { name: "返回" }));
  expect(screen.getByRole("button", { name: /较早的动态/ })).toBeTruthy();
  expect(screen.queryByLabelText("未读")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "全部" }));
  await screen.findByText("还没有新进展");
  fireEvent.click(screen.getByRole("button", { name: /^未读/ }));
  await screen.findByText("没有未读动态");
});

it("retains topics and the full unread count on refresh failure, then recovers", async () => {
  let unavailable = false;
  mockApi({ "/api/topics": () => unavailable ? new Response(null, { status: 503 }) : Response.json({ topics }) });
  render(<WorkspaceShell />);
  await screen.findByText("Alpha");
  const refresh = screen.getByRole("button", { name: "刷新" });
  unavailable = true;
  fireEvent.click(refresh);
  await screen.findByRole("alert");
  expect(screen.getByText("Alpha")).toBeTruthy();
  expect(screen.getByRole("button", { name: /最新动态/ }).textContent).toContain("54");
  unavailable = false;
  fireEvent.click(refresh);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("allows retrying a session outage instead of showing the login form", async () => {
  let unavailable = true;
  mockApi({ "/api/auth/me": () => unavailable ? new Response(null, { status: 503 }) : Response.json({ user }) });
  render(<WorkspaceShell />);
  await screen.findByRole("alert");
  unavailable = false;
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByText("Alpha");
});

it("preserves unsaved config through invitation refresh and resetting another override", async () => {
  const invites: { id: string; code: string; createdAt: string }[] = [];
  mockApi({
    "/api/admin/settings": () => Response.json({ registrationMode: "invite_only" }),
    "/api/admin/waitlist": () => Response.json({ entries: [] }),
    "/api/admin/invites": ({ method }) => {
      if (method !== "POST") return Response.json({ invites });
      const invite = { id: "i", code: "demo-invite", createdAt: "2026-01-01" };
      invites.push(invite);
      return Response.json({ invite });
    },
    "/api/admin/runtime-config": ({ method }) => Response.json({
      fields: Object.fromEntries(RUNTIME_CONFIG_KEYS.map((key) => [key, {
        secret: key.endsWith("API_KEY"), source: "env", hasOverride: key === "LLM_MODEL" && !method,
        value: key === "LLM_MODEL" ? (method === "PATCH" ? "fallback" : "demo") : null,
      }])),
      availableProviders: { search: [], fetch: [], twitter: [] },
    }),
  });
  render(<AdminConsole />);
  const fast = await screen.findByLabelText("轻量模型名称（可选）");
  fireEvent.change(fast, { target: { value: "draft" } });
  fireEvent.click(screen.getByRole("button", { name: "生成邀请链接" }));
  await screen.findByText("demo-invite");
  expect(screen.getByDisplayValue("draft")).toBe(fast);
  fireEvent.click(screen.getByRole("button", { name: "清除覆盖" }));
  await screen.findByDisplayValue("fallback");
  expect(screen.getByDisplayValue("draft")).toBe(fast);
  fireEvent.click(screen.getByRole("button", { name: "撤销更改" }));
  expect(screen.queryByDisplayValue("draft")).toBeNull();
});
