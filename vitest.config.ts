import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    // Authentication scenarios intentionally perform several production-strength hashes.
    testTimeout: 15000,
    // Multi-account fixtures also hash and verify real credentials. A busy
    // Windows machine can need longer than Vitest's default 10-second hook.
    hookTimeout: 30000,
  },
});
