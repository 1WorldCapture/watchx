import { Hono } from "hono";
import { requireAuth } from "./auth/middleware.js";
import type { AppVariables, Env } from "./env.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { chatRoutes } from "./routes/chat.js";
import { copilotkitRoutes } from "./routes/copilotkit.js";
import { oauthRoutes } from "./routes/oauth.js";
import { feedRoutes, topicRoutes } from "./routes/topics.js";

export { UserWorkspace } from "./workspace/user-workspace.js";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.get("/healthz", (c) => {
  return c.json({
    ok: true,
    service: "watchx-worker",
    environment: c.env.ENVIRONMENT ?? "local",
    runtime: "cloudflare-workers",
    timestamp: new Date().toISOString(),
  });
});

app.route("/", oauthRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/chat", chatRoutes);
app.route("/api/copilotkit", copilotkitRoutes);
app.route("/api/topics", topicRoutes);
app.route("/api", feedRoutes);

app.get("/api/workspace/status", requireAuth, async (c) => {
  const user = c.get("user");
  const stub = c.env.USER_WORKSPACE.getByName(user.id);
  const status = await stub.getStatus(user.id);
  return c.json({ userId: user.id, ...status });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

app.onError((err, c) => {
  console.error("[watchx-worker] unhandled error:", err);
  return c.json({ error: "Internal server error" }, 500);
});

export default app;
