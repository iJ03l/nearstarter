import { NextRequest } from "next/server";

interface CloudflareEnv {
  API?: {
    fetch(request: Request): Promise<Response>;
  };
  API_BASE_URL?: string;
}

async function getCloudflareEnv(): Promise<CloudflareEnv> {
  try {
    const mod = await import("cloudflare:workers");
    return (mod.env ?? {}) as CloudflareEnv;
  } catch {
    return {};
  }
}

async function proxyRequest(request: NextRequest, pathSegments: string[]): Promise<Response> {
  const cfEnv = await getCloudflareEnv();
  const incomingUrl = new URL(request.url);
  const subPath = `/api/${pathSegments.join("/")}${incomingUrl.search}`;

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("connection");

  const init: RequestInit = {
    method: request.method,
    headers,
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  // Production on Cloudflare Workers: zero-latency Service Binding to nearstarter-api Worker/Container
  if (cfEnv.API && typeof cfEnv.API.fetch === "function") {
    const targetReq = new Request(`https://nearstarter-api.internal${subPath}`, init);
    return cfEnv.API.fetch(targetReq);
  }

  // Local dev or HTTP upstream URL
  const baseUrl =
    cfEnv.API_BASE_URL ||
    process.env.API_BASE_URL ||
    "http://127.0.0.1:8080";
  const upstreamUrl = `${baseUrl.replace(/\/$/, "")}${subPath}`;

  try {
    const upstream = await fetch(upstreamUrl, init);
    const respHeaders = new Headers(upstream.headers);
    respHeaders.delete("transfer-encoding");
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  } catch (err) {
    return Response.json(
      {
        error: "Unable to reach Nearstarter Go API backend",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 502 },
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function HEAD(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxyRequest(request, path);
}
