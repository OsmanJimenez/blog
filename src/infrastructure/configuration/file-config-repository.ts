import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ConfigRepository } from "@application/ports";
import type { RedirectEntry, SiteConfig, ThemeConfig } from "@domain/entities";
import {
  redirectsConfigSchema,
  siteConfigSchema,
  themeConfigSchema,
} from "@infrastructure/schemas/contracts";

export class FileConfigRepository implements ConfigRepository {
  private readonly configDir: string;
  private siteCache: SiteConfig | null = null;
  private themeCache: ThemeConfig | null = null;
  private redirectsCache: readonly RedirectEntry[] | null = null;

  constructor(rootDir: string = process.cwd()) {
    this.configDir = resolve(rootDir, "config");
  }

  getSiteConfig(): SiteConfig {
    if (this.siteCache) return this.siteCache;
    const raw = JSON.parse(readFileSync(resolve(this.configDir, "site.json"), "utf-8"));
    const parsed = siteConfigSchema.parse(raw);
    this.siteCache = parsed;
    return parsed;
  }

  getThemeConfig(): ThemeConfig {
    if (this.themeCache) return this.themeCache;
    const raw = JSON.parse(readFileSync(resolve(this.configDir, "theme.json"), "utf-8"));
    const parsed = themeConfigSchema.parse(raw);
    this.themeCache = parsed;
    return parsed;
  }

  getRedirects(): readonly RedirectEntry[] {
    if (this.redirectsCache) return this.redirectsCache;
    const raw = JSON.parse(readFileSync(resolve(this.configDir, "redirects.json"), "utf-8"));
    const parsed = redirectsConfigSchema.parse(raw);
    this.redirectsCache = parsed.redirects;
    return parsed.redirects;
  }
}

/**
 * Generates validated CSS Custom Properties from ThemeConfig.
 * Every value has already been validated by themeConfigSchema.
 */
export function buildThemeCssVariables(theme: ThemeConfig): string {
  const densityScale =
    theme.density === "compact" ? "0.9" : theme.density === "spacious" ? "1.1" : "1";

  return `:root {
  --font-heading: ${theme.typography.heading};
  --font-body: ${theme.typography.body};
  --font-article: ${theme.typography.article};
  --font-code: ${theme.typography.code};
  --radius-base: ${theme.radius};
  --layout-max-width: ${theme.layout.maxWidth};
  --layout-article-width: ${theme.layout.articleWidth};
  --density-scale: ${densityScale};

  --color-primary: ${theme.light.primary};
  --color-primary-foreground: ${theme.light.primaryForeground};
  --color-accent: ${theme.light.accent};
  --color-background: ${theme.light.background};
  --color-foreground: ${theme.light.foreground};
  --color-surface: ${theme.light.surface};
  --color-surface-subtle: ${theme.light.surfaceSubtle};
  --color-muted: ${theme.light.muted};
  --color-border: ${theme.light.border};
  --color-success: ${theme.light.success};
  --color-warning: ${theme.light.warning};
  --color-danger: ${theme.light.danger};
}

html.dark {
  --color-primary: ${theme.dark.primary};
  --color-primary-foreground: ${theme.dark.primaryForeground};
  --color-accent: ${theme.dark.accent};
  --color-background: ${theme.dark.background};
  --color-foreground: ${theme.dark.foreground};
  --color-surface: ${theme.dark.surface};
  --color-surface-subtle: ${theme.dark.surfaceSubtle};
  --color-muted: ${theme.dark.muted};
  --color-border: ${theme.dark.border};
  --color-success: ${theme.dark.success};
  --color-warning: ${theme.dark.warning};
  --color-danger: ${theme.dark.danger};
}`;
}
