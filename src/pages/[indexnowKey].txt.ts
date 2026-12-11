import type { APIRoute } from "astro";
import { editorialService } from "@infrastructure/composition";

export function getStaticPaths() {
  const site = editorialService.getSiteConfig();
  const key = site.integrations.crawlers.indexNowKey?.trim();
  if (!key) return [];
  return [{ params: { indexnowKey: key } }];
}

export const GET: APIRoute = ({ params }) => {
  return new Response(`${params.indexnowKey ?? ""}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
