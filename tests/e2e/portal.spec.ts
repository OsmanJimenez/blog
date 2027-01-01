import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function selectTheme(page: Page, mode: "light" | "dark" | "system") {
  await page.locator("header [data-theme-trigger]").first().click();
  await page.locator(`header [data-theme-choice="${mode}"]`).first().click();
}

test.describe("Editorial Portal E2E & Accessibility", () => {
  test("home page renders discovery bar, bento featured, widgets, bookmarks, and excludes drafts/scheduled", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Osman Jimenez Blog/);
    await expect(page.getByRole("tablist", { name: "Filtrar por categoría" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Más recientes" })).toBeVisible();
    await expect(page.getByLabel("Sorpréndeme")).toBeVisible();

    // In-place category filtering without navigation
    await page.locator('[data-home-filter="infraestructura"]').click();
    await expect(page.locator("[data-home-filtered-grid]")).toBeVisible();
    await page.locator('[data-home-filter="all"]').click();

    // Featured rotator cycles to next selection
    const featuredNext = page.locator("[data-featured-next]");
    if (await featuredNext.isVisible()) {
      await featuredNext.click();
    }

    // Bookmark persistence & header badge
    await page.locator("[data-bookmark-toggle]:visible").first().click();
    await expect(page.locator("[data-saved-count-badge]")).toHaveText("1");
    await expect(page.locator("[data-saved-posts-widget]")).toBeVisible();

    // Draft and future scheduled posts must NOT appear publicly
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("Borrador interno");
    expect(bodyText).not.toContain("Publicación programada para el futuro");

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);
  });

  test("article detail page renders TOC, Expressive Code, callouts, sources, and related posts", async ({ page }) => {
    await page.goto("/posts/arquitectura-hexagonal-sitios-estaticos-astro/");
    await expect(page.locator("h1")).toContainText("Arquitectura hexagonal pragmática");
    await expect(page.locator(".editorial-prose .callout-tip")).toBeVisible();
    await expect(page.locator(".editorial-prose .expressive-code")).toBeVisible();
    await expect(page.getByText("Fuentes y referencias")).toBeVisible();
    await expect(page.getByText("Publicaciones relacionadas")).toBeVisible();

    await page.locator("[data-copy-link]").last().click();
    await expect(page.locator("[data-copy-label]").first()).toBeVisible();
  });

  test("Pagefind quick search dialog and /search/ page return real results", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Control+k");
    const dialog = page.locator("#quick-search-dialog");
    await expect(dialog).toBeVisible();

    await page.fill("#quick-search-input", "Pagefind");
    await expect(page.locator("#quick-search-results a").first()).toContainText("Pagefind", {
      timeout: 8000,
    });

    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();

    await page.goto("/search/");
    await page.fill("#adv-search-q", "Astro");
    await expect(page.locator("#adv-search-results a").first()).toBeVisible({ timeout: 8000 });
  });

  test("catalog filtering on /posts/ filters across the complete catalog", async ({ page }) => {
    await page.goto("/posts/");
    await page.selectOption("#catalog-category", "Infraestructura");
    await expect(page.locator("#catalog-dynamic-list")).toContainText("Pagefind", {
      timeout: 8000,
    });
    await page.click("#catalog-reset");
    await expect(page.locator("#catalog-static-view")).toBeVisible();
  });

  test("theme menu switches light/dark/system mode and persists across reload", async ({ page }) => {
    await page.goto("/");
    await selectTheme(page, "dark");
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);

    await selectTheme(page, "light");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });

  test("mobile viewport has compact header, working drawer, and zero horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileRoutes = [
      "/",
      "/categories/",
      "/about/",
      "/rutas/",
      "/rutas/angular-reactivo/",
      "/posts/",
      "/posts/arquitectura-hexagonal-sitios-estaticos-astro/",
    ];

    for (const route of mobileRoutes) {
      await page.goto(route);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasOverflow, `Horizontal overflow on mobile route ${route}`).toBe(false);
    }

    await page.goto("/");
    const menuBtn = page.locator("[data-mobile-menu-toggle]");
    await menuBtn.click();
    await expect(page.locator("#mobile-nav-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#mobile-nav-panel")).not.toBeVisible();
  });

  test("featured titles wrap without horizontal overflow before and after rotation", async ({ page }) => {
    await page.clock.setFixedTime(new Date(0)); // Keep the initial server-rendered slide.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const title = page.locator("[data-featured-lead-slot] h2 a");
    const next = page.locator("[data-featured-next]");

    async function expectTitleToFit(text: string) {
      // Pin the content without depending on the date-selected articles.
      await title.evaluate((link, value) => {
        link.textContent = value;
      }, text);
      const fits = await title.evaluate((link) => {
        const heading = link.parentElement!;
        const bounds = heading.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(link);
        const lines = Array.from(range.getClientRects());
        return (
          new Set(lines.map((line) => line.top)).size > 1 &&
          getComputedStyle(heading).webkitLineClamp === "none" &&
          lines.every((line) => line.left >= bounds.left - 1 && line.right <= bounds.right + 1)
        );
      });
      expect(fits, text).toBe(true);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasOverflow, text).toBe(false);
    }

    const longTitle = "Cómo solucionar ERR_CERT_AUTHORITY_INVALID y errores de certificados SSL";
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      await expect(next).toHaveAttribute("data-bound", "true");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expectTitleToFit(longTitle);
      await next.focus();
      await page.keyboard.press("Enter");
      await expect(title).not.toHaveText(longTitle);
      await expectTitleToFit(`${longTitle} con ERR_CERTIFICATE_TRANSPARENCY_REQUIRED`);
    }
  });

  test("RSS, category RSS, news sitemap, OG PNG card, robots.txt AI policy, and SEO metadata behave correctly", async ({ request, page }) => {
    const rssRes = await request.get("/rss.xml");
    expect(rssRes.status()).toBe(200);
    const rssXml = await rssRes.text();
    expect(rssXml).toContain("arquitectura-hexagonal-sitios-estaticos-astro");
    expect(rssXml).not.toContain("borrador-guia-cloudflare-workers");
    expect(rssXml).not.toContain("publicacion-programada-futuro");

    const catRssRes = await request.get("/categories/desarrollo-de-software/rss.xml");
    expect(catRssRes.status()).toBe(200);
    const catRssXml = await catRssRes.text();
    expect(catRssXml).toContain("arquitectura-hexagonal-sitios-estaticos-astro");

    // Parse the actual XML served by Astro, including encoded HTML and
    // category subset identity. Never depend on the current post count.
    const rssCheck = await page.evaluate(({ rssXml, catRssXml }) => {
      const ns = "http://purl.org/rss/1.0/modules/content/";
      const dc = "http://purl.org/dc/elements/1.1/";
      const parser = new DOMParser();
      const read = (xml: string) => parser.parseFromString(xml, "application/xml");
      const all = read(rssXml);
      const category = read(catRssXml);
      const errors: string[] = [];
      if (all.querySelector("parsererror") || category.querySelector("parsererror")) errors.push("XML parse failure");
      const items = new Map<string, string>();
      let codeblocks = 0;
      for (const item of all.querySelectorAll("channel > item")) {
        const link = item.querySelector("link")?.textContent ?? "";
        const summary = item.querySelector("description")?.textContent ?? "";
        const content = item.getElementsByTagNameNS(ns, "encoded")[0]?.textContent ?? "";
        if (!link || item.querySelector("guid")?.textContent !== link || items.has(link)) errors.push("identity: " + link);
        if (!summary || content.length <= summary.length || !item.getElementsByTagNameNS(dc, "creator")[0]?.textContent) errors.push("incomplete: " + link);
        const body = parser.parseFromString(content, "text/html");
        if (body.querySelector("script, style, iframe, button, input")) errors.push("unsafe/nonportable: " + link);
        if ([...body.querySelectorAll("[href], [src]")].some((element) => {
          const value = element.getAttribute("href") ?? element.getAttribute("src") ?? "";
          return !/^(https?:|mailto:)/.test(value);
        })) errors.push("relative URI: " + link);
        codeblocks += body.querySelectorAll("pre > code").length;
        items.set(link, content);
      }
      for (const item of category.querySelectorAll("channel > item")) {
        const link = item.querySelector("link")?.textContent ?? "";
        if (items.get(link) !== item.getElementsByTagNameNS(ns, "encoded")[0]?.textContent) errors.push("category body mismatch: " + link);
      }
      return { errors, items: items.size, categoryItems: category.querySelectorAll("channel > item").length, codeblocks };
    }, { rssXml, catRssXml });
    expect(rssCheck.errors).toEqual([]);
    expect(rssCheck.items).toBeGreaterThan(0);
    expect(rssCheck.categoryItems).toBeGreaterThan(0);
    expect(rssCheck.codeblocks).toBeGreaterThan(0);

    const newsSitemapRes = await request.get("/news-sitemap.xml");
    expect(newsSitemapRes.status()).toBe(200);
    expect(await newsSitemapRes.text()).toContain("http://www.google.com/schemas/sitemap-news/0.9");

    const ogPngRes = await request.get("/og/arquitectura-hexagonal-sitios-estaticos-astro.png");
    expect(ogPngRes.status()).toBe(200);
    expect(ogPngRes.headers()["content-type"]).toContain("image/png");

    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Sitemap:");
    expect(robotsTxt).toContain("User-agent: OAI-SearchBot");
    expect(robotsTxt).toContain("User-agent: GPTBot");

    // Inspect real built HTML metadata for an article with an editorial cover.
    await page.goto("/posts/arquitectura-hexagonal-sitios-estaticos-astro/");
    expect(await page.locator('link[rel="canonical"]').count()).toBe(1);
    expect(await page.locator('meta[name="description"]').count()).toBe(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /max-image-preview:large/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /\/media\/posts\/arquitectura-hexagonal-sitios-estaticos-astro\/cover\.webp$/
    );

    const jsonLdScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(jsonLdScripts.length).toBeGreaterThanOrEqual(2);
    const parsedLd = jsonLdScripts.map((txt) => JSON.parse(txt) as Record<string, unknown>);
    const articleLd = parsedLd.find((item) => item["@type"] === "BlogPosting");
    expect(articleLd).toBeTruthy();
    const imageLd = articleLd?.image as Record<string, unknown> | undefined;
    expect(imageLd?.contentUrl).toBeTruthy();
    expect(imageLd?.creditText).toBeTruthy();
    expect(imageLd?.license).toBeTruthy();
    expect(imageLd?.acquireLicensePage).toBeTruthy();
    expect(parsedLd.some((item) => item["@type"] === "BreadcrumbList")).toBe(true);

    const sitemapRes = await request.get("/sitemap-0.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemap = await sitemapRes.text();
    const entries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)];
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    const articleEntry = entries.find(([, entry]) => entry?.includes(`<loc>${canonical}</loc>`))?.[1];
    const lastmod = articleEntry?.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
    expect(Date.parse(lastmod ?? "")).toBe(
      Date.parse(String(articleLd?.dateModified ?? articleLd?.datePublished))
    );
    expect(sitemap).not.toContain("borrador-guia-cloudflare-workers");
    expect(sitemap).not.toContain("publicacion-programada-futuro");

    // Verify ProfilePage + BreadcrumbList on author profile
    await page.goto("/authors/osman-jimenez/");
    const authorLd = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
      (txt) => JSON.parse(txt) as Record<string, unknown>
    );
    const profileLd = authorLd.find((item) => item["@type"] === "ProfilePage");
    expect(profileLd).toBeTruthy();
    expect((profileLd?.mainEntity as Record<string, unknown> | undefined)?.identifier).toBe("osman-jimenez");
    expect(authorLd.some((item) => item["@type"] === "BreadcrumbList")).toBe(true);

    // Verify BreadcrumbList on /categories/, /about/, and /posts/
    for (const route of ["/categories/", "/about/", "/posts/"]) {
      await page.goto(route);
      const routeLd = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
        (txt) => JSON.parse(txt) as Record<string, unknown>
      );
      expect(routeLd.some((item) => item["@type"] === "BreadcrumbList"), `Missing BreadcrumbList on ${route}`).toBe(true);
    }

    await page.goto("/ruta-inexistente-404/");
    await expect(page.locator("h1")).toContainText("Esta página no existe");
  });

  test("reading paths resolve real ordered articles, canonicals, navigation and sitemap", async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const discovery = page.getByRole("region", { name: "Rutas de aprendizaje" });
    await expect(discovery).toBeVisible();
    await page.getByRole("link", { name: /Explorar las .* rutas/ }).click();
    await expect(page.locator("h1")).toHaveText("Rutas de aprendizaje");
    const pathLinks = await page.locator("main h2 a").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
    expect(pathLinks.length).toBeGreaterThanOrEqual(8);
    expect(new Set(pathLinks).size).toBe(pathLinks.length);
    const sitemap = await (await request.get("/sitemap-0.xml")).text();
    const llms = await (await request.get("/llms.txt")).text();
    expect(sitemap).toContain("https://blog.osmanjimenez.dev/rutas/");
    expect(llms).toContain("## Rutas de aprendizaje");
    expect(llms).toContain("(https://blog.osmanjimenez.dev/rutas/)");
    for (const url of pathLinks) {
      expect(sitemap).toContain(`https://blog.osmanjimenez.dev${url}`);
      expect(llms).toContain(`(https://blog.osmanjimenez.dev${url})`);
      await page.goto(url);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://blog.osmanjimenez.dev${url}`);
      const steps = page.locator("[data-reading-path-steps] li");
      expect(await steps.count()).toBeGreaterThanOrEqual(3);
      const articles = await steps.locator("h3 a").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
      expect(new Set(articles).size).toBe(articles.length);
      const schemas = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((value) => JSON.parse(value));
      const collection = schemas.find((schema) => schema["@type"] === "CollectionPage");
      expect(collection?.mainEntity.itemListElement.map((item: { url: string }) => item.url)).toEqual(articles.map((article) => `https://blog.osmanjimenez.dev${article}`));
      for (const article of articles) expect((await request.get(article)).status()).toBe(200);
    }
    await page.goto("/rutas/angular-reactivo/");
    const firstStep = page.locator("[data-reading-path-steps] li h3 a").first();
    await firstStep.click();
    await expect(page.getByRole("region", { name: "Continúa tu ruta de aprendizaje" })).toContainText("Lectura 1 de 5");
    await page.getByRole("link", { name: /Siguiente:/ }).click();
    await expect(page.getByRole("region", { name: "Continúa tu ruta de aprendizaje" })).toContainText("Lectura 2 de 5");
  });

  test("key pages pass WCAG 2.2 AA accessibility checks in light and dark modes", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const routesToScan = [
      "/",
      "/posts/",
      "/posts/arquitectura-hexagonal-sitios-estaticos-astro/",
      "/categories/",
      "/about/",
      "/search/",
      "/rutas/",
      "/rutas/angular-reactivo/",
    ];

    for (const route of routesToScan) {
      await page.goto(route);
      await selectTheme(page, "light");
      const lightScan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(lightScan.violations, `Light mode a11y violations on ${route}`).toEqual([]);

      await selectTheme(page, "dark");
      const darkScan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(darkScan.violations, `Dark mode a11y violations on ${route}`).toEqual([]);
    }
  });
});
