declare module "cloudflare:workers" {
  export interface CloudflareWorkerEnv {
    API?: {
      fetch(request: Request): Promise<Response>;
    };
    API_BASE_URL?: string;
  }

  export const env: CloudflareWorkerEnv;
}
