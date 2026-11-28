import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
    }),
  ],
  environments: {
    rsc: {
      build: {
        rolldownOptions: {
          external: [/^cloudflare:/],
        },
      },
    },
    ssr: {
      build: {
        rolldownOptions: {
          external: [/^cloudflare:/],
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
});
