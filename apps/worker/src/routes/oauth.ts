import {
  AuthorizationError, CimdFetchError, OAuthAuthorizationServer, OAuthResourceServer,
  authorizationErrorRedirect, insufficientScope,
} from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import type { AppVariables, Env } from "../env.js";
import { watchxMcp } from "./mcp.js";

export const oauthRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const scopes = ["watchx:read", "topics:write", "offline_access"];

function authorizationServer(env: Env) {
  return new OAuthAuthorizationServer<Env>({
    issuer: env.WATCHX_ORIGIN,
    resources: [`${env.WATCHX_ORIGIN}/mcp`],
    tokenEndpoint: "/api/oauth/token",
    clientIdMetadataDocumentEnabled: true,
    clientRegistrationEndpoint: "/api/oauth/register",
    scopesSupported: scopes,
    accessTokenTTL: 3600,
    refreshTokenIdleTTL: 30 * 86400,
  });
}

// The Web service binding uses an internal host. Never derive issuer or audience from forwarded headers.
for (const path of ["/.well-known/oauth-authorization-server", "/api/oauth/token", "/api/oauth/register"]) {
  oauthRoutes.all(path, (c) => authorizationServer(c.env).fetch(
    new Request(c.env.WATCHX_ORIGIN + path, c.req.raw), c.env, c.executionCtx as ExecutionContext,
  ));
}

for (const path of ["/mcp", "/.well-known/oauth-protected-resource/mcp"]) {
  oauthRoutes.all(path, (c) => {
    const issuer = c.env.WATCHX_ORIGIN;
    const origin = c.req.header("Origin");
    if (path === "/mcp" && origin !== undefined && origin !== issuer) return c.text("Forbidden", 403);
    const server = authorizationServer(c.env);
    const resource = new OAuthResourceServer<Env>({
      resourceMetadata: { resource: `${issuer}/mcp`, authorization_servers: [issuer], resource_name: "WatchX" },
      validateToken: (env) => (audience, token) => server.validateToken(audience, token, env),
      handler: {
        fetch(request, env, { auth }) {
          if (!auth.userId || !auth.clientId || !auth.scope.includes("watchx:read")) {
            return insufficientScope(auth, ["watchx:read"]);
          }
          return watchxMcp(env, auth.userId).fetch(request, {
            authInfo: { token: auth.token, clientId: auth.clientId, scopes: auth.scope, resource: new URL(auth.audience) },
          });
        },
      },
    });
    return resource.fetch(new Request(issuer + path, c.req.raw), c.env, c.executionCtx as ExecutionContext);
  });
}

// These routes are for the signed-in browser only, never for bearer tokens.
oauthRoutes.use("/api/oauth/*", async (c, next) => {
  if (c.req.header("Authorization")) return c.text("Forbidden", 403);
  await next();
}, requireAuth, async (c, next) => {
  if (c.req.method !== "GET" && c.req.header("Origin") !== c.env.WATCHX_ORIGIN) return c.text("Forbidden", 403);
  c.header("Cache-Control", "no-store");
  await next();
});

oauthRoutes.post("/api/oauth/consent", async (c) => {
  const oauth = authorizationServer(c.env).getOAuthApi(c.env);
  const query = new URL(c.req.url).search;
  try {
    const request = await oauth.parseAuthRequest(new Request(`${c.env.WATCHX_ORIGIN}/authorize${query}`));
    if (request.codeChallengeMethod !== "S256" || !request.codeChallenge) {
      return c.json({ redirectTo: authorizationErrorRedirect(request, "invalid_request", "S256 PKCE required") });
    }
    if (request.scope.some((scope) => !scopes.includes(scope))) {
      return c.json({ redirectTo: authorizationErrorRedirect(request, "invalid_scope") });
    }
    const details = await oauth.describeConsent(request);
    const { handle, headers } = await oauth.beginConsent(request);
    return Response.json({ handle, details }, { headers });
  } catch (err) {
    if (err instanceof AuthorizationError && err.redirectTo) return c.json({ redirectTo: err.redirectTo });
    if (err instanceof AuthorizationError || err instanceof CimdFetchError) {
      return c.json({ error: "无法验证客户端或回调地址，请从客户端重新连接。" }, 400);
    }
    throw err;
  }
});

const decision = z.object({
  handle: z.string().min(1).max(256), userId: z.string(),
  access: z.enum(["deny", "read", "write"]),
});

oauthRoutes.post("/api/oauth/decision", async (c) => {
  const body = decision.safeParse(await c.req.json().catch(() => null));
  const userId = c.get("user").id;
  if (!body.success || body.data.userId !== userId) return c.json({ error: "登录状态已变更，请重新连接。" }, 400);
  const { handle, access } = body.data;
  const oauth = authorizationServer(c.env).getOAuthApi(c.env);
  try {
    if (access === "deny") {
      const { redirectTo, headers } = await oauth.denyConsent(c.req.raw, handle);
      headers.delete("Location");
      return Response.json({ redirectTo }, { headers });
    }
    const { request, headers } = await oauth.approveConsent(c.req.raw, handle);
    const scope = ["watchx:read"];
    if (access === "write" && (!request.scope.length || request.scope.includes("topics:write"))) scope.push("topics:write");
    if (request.scope.includes("offline_access")) scope.push("offline_access");
    const { clientName, redirectHost, clientDomain } = await oauth.describeConsent(request);
    const { redirectTo } = await oauth.completeAuthorization({
      request, userId, scope, props: {}, metadata: { clientName, redirectHost, clientDomain },
    });
    return Response.json({ redirectTo }, { headers });
  } catch (err) {
    if (err instanceof AuthorizationError || err instanceof CimdFetchError) {
      return c.json({ error: "授权请求已失效，请从客户端重新连接。" }, 400);
    }
    throw err;
  }
});

oauthRoutes.get("/api/oauth/grants", async (c) => {
  const oauth = authorizationServer(c.env).getOAuthApi(c.env);
  const { items, cursor } = await oauth.listUserGrants(c.get("user").id, { cursor: c.req.query("cursor"), limit: 50 });
  return c.json({ endpoint: `${c.env.WATCHX_ORIGIN}/mcp`, cursor, grants: items.map(({ id, metadata, scope, createdAt }) => ({
    id, ...metadata, scope, createdAt,
  })) });
});

oauthRoutes.delete("/api/oauth/grants/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^[\w-]+$/.test(id)) return c.json({ error: "Invalid grant" }, 400);
  await authorizationServer(c.env).getOAuthApi(c.env).revokeGrant(id, c.get("user").id);
  return c.json({ ok: true });
});
