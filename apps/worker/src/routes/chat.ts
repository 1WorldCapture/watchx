import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import type { AppVariables, Env } from "../env.js";

const ChatMessageRequestSchema = z.object({
  message: z.string().trim().min(1, "Message cannot be empty").max(8_000),
  requestId: z.string().trim().min(1).max(128).optional(),
});

export const chatRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

chatRoutes.use("*", requireAuth);

/**
 * Retrieve the user's Master Coordinator Agent transcript and pending TopicProposals.
 */
chatRoutes.get("/history", async (c) => {
  const user = c.get("user");
  const stub = c.env.USER_WORKSPACE.getByName(user.id);
  const history = await stub.getMasterHistory(user.id);
  return c.json(history);
});

/**
 * Send a conversational message to the user's Master Coordinator Agent.
 */
chatRoutes.post("/messages", async (c) => {
  const user = c.get("user");
  const body = await c.req.json().catch(() => null);
  const parsed = ChatMessageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid chat message payload", details: parsed.error.flatten() }, 400);
  }

  const stub = c.env.USER_WORKSPACE.getByName(user.id);
  try {
    const result = await stub.chatMaster(user.id, parsed.data.message, parsed.data.requestId);
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to run Master Agent";
    const status = message.includes("LLM is not configured") ? 503 : 500;
    return c.json({ error: message }, status);
  }
});
