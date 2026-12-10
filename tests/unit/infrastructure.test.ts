import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isSafeHref, PathSecurityError, resolveSafePath } from "@infrastructure/content/path-security";
import { processMarkdown } from "@infrastructure/markdown/processor";
import { buildThemeCssVariables, FileConfigRepository } from "@infrastructure/configuration/file-config-repository";
import { validateRepositoryContent } from "../../scripts/content-validate";

describe("Infrastructure security and Markdown pipeline", () => {
  const rootDir = process.cwd();
  const contentDir = resolve(rootDir, "content");

  it("resolves safe relative paths and blocks path traversal", () => {
    const resolved = resolveSafePath(contentDir, "authors/osman-jimenez.json");
    expect(resolved.endsWith("osman-jimenez.json")).toBe(true);

    expect(() => resolveSafePath(contentDir, "../package.json")).toThrow(PathSecurityError);
    expect(() => resolveSafePath(contentDir, "/etc/passwd")).toThrow(PathSecurityError);
    expect(() => resolveSafePath(contentDir, "C:\\Windows\\win.ini")).toThrow(PathSecurityError);
    expect(() => resolveSafePath(contentDir, "authors/non-existent.json")).toThrow(PathSecurityError);
  });

  it("validates safe URL protocols", () => {
    expect(isSafeHref("https://docs.astro.build/")).toBe(true);
    expect(isSafeHref("/posts/")).toBe(true);
    expect(isSafeHref("mailto:test@example.com")).toBe(true);
    expect(isSafeHref("javascript:alert(1)")).toBe(false);
    expect(isSafeHref("data:text/html,<script>alert(1)</script>")).toBe(false);
  });

  it("processes Markdown with callouts, TOC, Expressive Code, and sanitizes dangerous HTML", async () => {
    const md = [
      "## Sección inicial",
      "",
      "Texto con [enlace malicioso](javascript:alert(1)) y <script>alert('xss')</script>.",
      "",
      ":::tip",
      "Consejo editorial verificado.",
      ":::",
      "",
      "```ts title=\"demo.ts\"",
      "export const answer = 42;",
      "```",
      "",
      "### Subsección técnica",
      "",
      "| Col | Val |",
      "|---|---|",
      "| A | 1 |",
    ].join("\n");

    const result = await processMarkdown(md);

    expect(result.headings).toEqual([
      { depth: 2, slug: "sección-inicial", text: "Sección inicial" },
      { depth: 3, slug: "subsección-técnica", text: "Subsección técnica" },
    ]);
    expect(result.html).toContain('data-callout="tip"');
    expect(result.html).toContain("demo.ts");
    expect(result.html).toContain("expressive-code");
    expect(result.html).toContain("table-scroll-wrapper");
    expect(result.html).not.toContain("<script>");
    expect(result.html).not.toContain("javascript:alert");
  });

  it("generates validated CSS custom properties from config/theme.json", () => {
    const repo = new FileConfigRepository(rootDir);
    const css = buildThemeCssVariables(repo.getThemeConfig());
    expect(css).toContain(":root {");
    expect(css).toContain("html.dark {");
    expect(css).toContain("--color-primary:");
    expect(css).toContain("--layout-article-width:");
  });

  it("passes full repository content validation with zero errors", () => {
    const issues = validateRepositoryContent(rootDir);
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });
});
