import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    // Authentication scenarios intentionally perform several production-strength hashes.
    testTimeout: 15000,
  },
});
