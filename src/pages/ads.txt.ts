import type { APIRoute } from "astro";
import { editorialService } from "@infrastructure/composition";

export const GET: APIRoute = () => {
  const site = editorialService.getSiteConfig();
  const ads = site.integrations.advertising;

  const content =
    ads.enabled && ads.adsTxt
      ? `${ads.adsTxt.trim()}\n`
      : "# Advertising is currently disabled in config/site.json\n";

  return new Response(content, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
