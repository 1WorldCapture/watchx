import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface ServiceBindingFetcher {
  fetch(request: Request): Promise<Response>;
}

interface WatchXCloudflareEnv {
  WATCHX_API?: ServiceBindingFetcher;
}

async function resolveServiceBinding(): Promise<ServiceBindingFetcher | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const env = ctx.env as WatchXCloudflareEnv | undefined;
    return env?.WATCHX_API ?? null;
  } catch {
    return null;
  }
}

/**
 * Same-origin /api/* reverse proxy.
 * - On Cloudflare Workers: forwards over the WATCHX_API Service Binding (zero public hop).
 * - In local dev: forwards to WATCHX_WORKER_URL (default http://127.0.0.1:8787).
 * Preserves HttpOnly Set-Cookie headers and streaming SSE bodies.
 */
async function proxyToWorker(request: NextRequest): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const pathWithQuery = `${incomingUrl.pathname}${incomingUrl.search}`;

  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.delete("host");
  forwardHeaders.delete("connection");

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const localWorkerOrigin = process.env.WATCHX_WORKER_URL;
  const serviceBinding = localWorkerOrigin ? null : await resolveServiceBinding();
  let upstreamResponse: Response;

  if (serviceBinding) {
    const targetUrl = new URL(pathWithQuery, "https://watchx-api.internal");
    upstreamResponse = await serviceBinding.fetch(
      new Request(targetUrl.toString(), {
        method: request.method,
        headers: forwardHeaders,
        body,
      }),
    );
  } else {
    const workerOrigin = localWorkerOrigin ?? "http://127.0.0.1:8787";
    const targetUrl = new URL(pathWithQuery, workerOrigin);
    upstreamResponse = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body,
      redirect: "manual",
    });
  }

  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export async function GET(request: NextRequest) {
  return proxyToWorker(request);
}
export async function POST(request: NextRequest) {
  return proxyToWorker(request);
}
export async function PUT(request: NextRequest) {
  return proxyToWorker(request);
}
export async function PATCH(request: NextRequest) {
  return proxyToWorker(request);
}
export async function DELETE(request: NextRequest) {
  return proxyToWorker(request);
}
export async function OPTIONS(request: NextRequest) {
  return proxyToWorker(request);
}
