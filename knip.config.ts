import type { KnipConfig } from "knip";

export default {
  entry: [
    "src/index.ts",
    "src/remote.ts",
    "src/typert.host.ts",
    "src/client/index.tsx",
    "scripts/check-package.mjs",
    "scripts/proof-harness.tsx",
    "scripts/proof-primitives.tsx",
    "test/**/*.test.{ts,tsx}",
  ],
  ignoreExportsUsedInFile: true,
} satisfies KnipConfig;
