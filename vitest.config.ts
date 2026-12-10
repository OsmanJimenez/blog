import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@domain": resolve(import.meta.dirname, "src/domain"),
      "@application": resolve(import.meta.dirname, "src/application"),
      "@infrastructure": resolve(import.meta.dirname, "src/infrastructure"),
      "@ui": resolve(import.meta.dirname, "src/lib/ui"),
      "@presentation": resolve(import.meta.dirname, "src/presentation"),
      "@config": resolve(import.meta.dirname, "config"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
