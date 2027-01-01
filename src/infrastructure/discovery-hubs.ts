import definitions from "@config/discovery-hubs.json";
import type { PostSummary } from "@domain/entities";
import { resolveDiscoveryHubs } from "@domain/discovery-hubs";
import { editorialService } from "@infrastructure/composition";

export async function getDiscoveryHubs(posts?: readonly PostSummary[]) {
  const site = editorialService.getSiteConfig();
  return resolveDiscoveryHubs(definitions, posts ?? await editorialService.getPublicPosts(), site.url);
}
