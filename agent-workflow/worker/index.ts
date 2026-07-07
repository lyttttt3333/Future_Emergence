/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { handleAgentRunRequest, handleKnowledgeExpandRequest, type AgentRuntimeConfig } from "./agent-runtime";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

function agentRuntimeConfig(env?: Env): AgentRuntimeConfig {
  return {
    apiKey: env?.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY || "",
    baseUrl: env?.DEEPSEEK_BASE_URL || process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: env?.DEEPSEEK_MODEL || process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
  };
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env | undefined, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/agent/health") {
      const config = agentRuntimeConfig(env);
      return Response.json({
        ready: Boolean(config.apiKey.trim()),
        mode: "real",
        provider: "DeepSeek API",
        model: config.model,
        search: "DeepSeek Web Search",
      }, { status: config.apiKey.trim() ? 200 : 503 });
    }

    if (url.pathname === "/api/agent/run" && request.method === "POST") {
      return handleAgentRunRequest(request, agentRuntimeConfig(env));
    }

    if (url.pathname === "/api/knowledge/expand" && request.method === "POST") {
      return handleKnowledgeExpandRequest(request, agentRuntimeConfig(env));
    }

    if (url.pathname === "/_vinext/image") {
      if (!env) return new Response("Image bindings are unavailable", { status: 503 });
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
