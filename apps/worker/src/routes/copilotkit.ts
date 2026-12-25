import { EventType } from "@ag-ui/core";
import { Hono } from "hono";
import { requireAuth } from "../auth/middleware.js";
import type { AppVariables, Env } from "../env.js";

const SUPPORTED_AGENTS = new Set(["watchx_master", "default"]);

export const copilotkitRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

copilotkitRoutes.use("*", requireAuth);

/**
 * CopilotKit v2 runtime capability discovery endpoint (`GET /api/copilotkit/info`).
 */
copilotkitRoutes.get("/info", (c) => {
  return c.json({
    version: "1.93.1",
    agents: {
      watchx_master: {
        name: "watchx_master",
        description: "WatchX Master Coordinator Agent",
      },
      default: {
        name: "watchx_master",
        description: "WatchX Master Coordinator Agent",
      },
    },
    audioFileTranscriptionEnabled: false,
    mode: "sse",
    threadEndpoints: {
      list: false,
      inspect: false,
      mutations: false,
      realtimeMetadata: false,
    },
    suggestions: false,
    a2uiEnabled: false,
    openGenerativeUIEnabled: false,
    telemetryDisabled: true,
  });
});

/**
 * CopilotKit v2 connect endpoint (`POST /api/copilotkit/agent/:agentId/connect`).
 * Hydrates persisted PiHarness messages and pending proposals via AG-UI SSE snapshots.
 */
copilotkitRoutes.post("/agent/:agentId/connect", async (c) => {
  const agentId = c.req.param("agentId");
  if (!SUPPORTED_AGENTS.has(agentId)) {
    return c.json({ error: "Agent not found", message: `Unknown agent '${agentId}'` }, 404);
  }

  const user = c.get("user");
  const stub = c.env.USER_WORKSPACE.getByName(user.id);
  const rawBody = await c.req.text();

  return stub.fetch(
    new Request("https://watchx-do.internal/ag-ui/connect", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-watchx-user-id": user.id,
      },
      body: rawBody || "{}",
    }),
  );
});

/**
 * CopilotKit v2 run endpoint (`POST /api/copilotkit/agent/:agentId/run`).
 * Streams real-time AG-UI 1.0 SSE tokens, tool calls, and proposal state from PiHarness.
 */
copilotkitRoutes.post("/agent/:agentId/run", async (c) => {
  const agentId = c.req.param("agentId");
  if (!SUPPORTED_AGENTS.has(agentId)) {
    return c.json({ error: "Agent not found", message: `Unknown agent '${agentId}'` }, 404);
  }

  const user = c.get("user");
  const stub = c.env.USER_WORKSPACE.getByName(user.id);
  const rawBody = await c.req.text();

  return stub.fetch(
    new Request("https://watchx-do.internal/ag-ui/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-watchx-user-id": user.id,
      },
      body: rawBody || "{}",
      signal: c.req.raw.signal,
    }),
  );
});

/**
 * CopilotKit v2 stop endpoint (`POST /api/copilotkit/agent/:agentId/stop/:threadId`).
 */
copilotkitRoutes.post("/agent/:agentId/stop/:threadId", async (c) => {
  const agentId = c.req.param("agentId");
  if (!SUPPORTED_AGENTS.has(agentId)) {
    return c.json({ error: "Agent not found", message: `Unknown agent '${agentId}'` }, 404);
  }

  const user = c.get("user");
  const stub = c.env.USER_WORKSPACE.getByName(user.id);
  const stopped = await stub.abortMasterRun(user.id);

  if (!stopped) {
    return c.json({ stopped: false, message: "No active run" });
  }

  return c.json({
    stopped: true,
    interrupt: {
      type: EventType.RUN_ERROR,
      message: "Run stopped by user",
      code: "STOPPED",
    },
  });
});
