import * as path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@deepseek-ai/dsh-client-ui-primitives/client": path.resolve(
        import.meta.dirname,
        "scripts/proof-primitives.tsx",
      ),
    },
  },
  test: {
    testTimeout: 15000,
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["test/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "client",
          include: ["test/**/*.test.tsx"],
          environment: "happy-dom",
        },
      },
    ],
  },
});
