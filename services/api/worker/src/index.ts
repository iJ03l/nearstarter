import { DurableObject } from "cloudflare:workers";

export interface Env {
  API_CONTAINER: DurableObjectNamespace<NearstarterApiContainer>;
  DB: D1Database;
  AI_JUDGE_CACHE: KVNamespace;
  AI: Ai;
  WORKERS_AI_MODEL?: string;
}

const CONTAINER_PORT = 8080;
const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Cloudflare Container Durable Object hosting the Nearstarter Go backend.
 * Keeps a warm Go API instance on Cloudflare's network and forwards HTTP requests to port 8080.
 */
export class NearstarterApiContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() =>
        container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS),
      );
    }
  }

  async fetch(request: Request): Promise<Response> {
    this.starting ??= this.startAndWaitForReady().finally(() => {
      this.starting = undefined;
    });
    await this.starting;

    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    return this.ctx.container!.getTcpPort(CONTAINER_PORT).fetch(forwarded);
  }

  private async startAndWaitForReady(): Promise<void> {
    const container = this.ctx.container;
    if (!container) {
      throw new Error("Container runtime not bound to Durable Object");
    }
    if (!container.running) {
      container.start(container.images.base, {
        env: {
          PORT: String(CONTAINER_PORT),
          WORKERS_AI_MODEL: this.env.WORKERS_AI_MODEL ?? "@cf/google/gemma-4-26b-a4b-it",
        },
        enableInternet: true,
      });
      await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    }

    // Wait for Go /health endpoint readiness
    const port = container.getTcpPort(CONTAINER_PORT);
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const res = await port.fetch("http://container/health");
        if (res.ok) return;
      } catch {
        // Container still booting
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Nearstarter Go API container timed out waiting for /health");
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Edge-cached fast path for 1-AI-Judge lookups via Cloudflare KV
    if (request.method === "GET" && url.pathname.startsWith("/api/judgements/cached/")) {
      const slug = decodeURIComponent(url.pathname.slice("/api/judgements/cached/".length));
      const cached = await env.AI_JUDGE_CACHE.get(`judge:${slug}`, "text");
      if (cached) {
        return new Response(cached, {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "x-nearstarter-cache": "HIT-KV",
          },
        });
      }
      return Response.json({ cached: false }, { status: 404 });
    }

    // Edge Workers AI evaluation endpoint callable via Service Binding
    if (request.method === "POST" && url.pathname === "/_internal/ai/judge") {
      const body = (await request.json()) as { model?: string; prompt?: string };
      if (!body.prompt) {
        return Response.json({ error: "prompt required" }, { status: 400 });
      }
      const model = (body.model || env.WORKERS_AI_MODEL || "@cf/google/gemma-4-26b-a4b-it") as keyof AiModels;
      const result = await env.AI.run(model, {
        messages: [
          {
            role: "system",
            content: "You are the official Loops.house NEAR Hackathon AI Judge. Output strictly valid JSON.",
          },
          { role: "user", content: body.prompt },
        ],
        chat_template_kwargs: { enable_thinking: false },
      } as Record<string, unknown>);

      const record = result as {
        response?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = record.response ?? record.choices?.[0]?.message?.content ?? "";
      return Response.json({ content });
    }

    // Route all API traffic to singleton Go Backend Container Durable Object
    const stub = env.API_CONTAINER.getByName("nearstarter-api-primary");
    return stub.fetch(request);
  },
} satisfies ExportedHandler<Env>;
