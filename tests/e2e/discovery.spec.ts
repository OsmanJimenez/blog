import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("explorer discovery is server-rendered, links to exact formats and preserves article URLs", async ({ browser, baseURL, request }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto("/explorar/");
  await expect(page.locator("h1")).toHaveText("Explorar conocimiento");
  await expect(page.locator('a[href="/explorar/tema/frontend-interfaces/"]')).toBeVisible();
  await expect(page.locator('a[href="/explorar/formato/tutoriales/"]')).toBeVisible();
  await expect(page.locator('a[href="/explorar/formato/guias/"]')).toBeVisible();
  await page.locator('a[href="/explorar/tema/frontend-interfaces/"]').click();
  await expect(page.locator("h1")).toHaveText("Frontend e interfaces");
  await expect(page.locator('a[href="/posts/angular-computed-dependencias-dinamicas-untracked/"]')).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://blog.osmanjimenez.dev/explorar/tema/frontend-interfaces/");
  await expect(page.locator('a[href="/rutas/angular-reactivo/"]')).toBeVisible();
  await page.goto("/explorar/formato/guias/");
  await expect(page.getByRole("link", { name: "Página siguiente" })).toBeVisible();
  await page.getByRole("link", { name: "Página siguiente" }).click();
  await expect(page.locator("h1")).toHaveText("Guías técnicas · Página 2");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://blog.osmanjimenez.dev/explorar/formato/guias/page/2/");
  const llms = await request.get("/llms.txt");
  expect(await llms.text()).toContain("https://blog.osmanjimenez.dev/explorar/tema/frontend-interfaces/");
  const sitemap = await request.get("/sitemap-0.xml");
  expect(await sitemap.text()).toContain("https://blog.osmanjimenez.dev/explorar/formato/guias/");
  await context.close();
});

test("new exploration layouts are responsive and accessible in both themes", async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/explorar/", "/explorar/tema/frontend-interfaces/", "/explorar/tema/infraestructura-seguridad/", "/explorar/formato/casos-de-estudio/"]) {
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), path + " " + width).toBe(true);
    }
  }
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode });
    for (const path of ["/explorar/", "/explorar/tema/frontend-interfaces/", "/explorar/tema/infraestructura-seguridad/", "/explorar/formato/casos-de-estudio/"]) {
      await page.goto(path);
      if (mode === "dark") await expect(page.locator("html")).toHaveClass(/dark/);
      else await expect(page.locator("html")).not.toHaveClass(/dark/);
      const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(audit.violations, path + " " + mode).toEqual([]);
    }
  }
});
