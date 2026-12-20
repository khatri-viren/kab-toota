import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Several offline integration tests spawn short-lived Git/Docker stand-ins. Under Vitest's
    // default parallel file load, startup can exceed Vitest's 5s default without test progress
    // being blocked on the behavior under test.
    testTimeout: 30_000,
  },
});
