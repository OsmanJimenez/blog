import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface SiteConfigPartial {
  url: string;
  integrations?: {
    crawlers?: {
      indexNowKey?: string | null;
    };
  };
}

/**
 * Notifies IndexNow (Bing and compatible search engines) ONLY for newly added,
 * modified, or removed post URLs derived from git diff. Never submits all URLs blindly.
 */
async function main() {
  const site = JSON.parse(
    readFileSync(resolve(process.cwd(), "config/site.json"), "utf-8")
  ) as SiteConfigPartial;

  const key = process.env.INDEXNOW_KEY || site.integrations?.crawlers?.indexNowKey;
  if (!key) {
    console.log("IndexNow: no key configured (INDEXNOW_KEY or config/site.json). Skipping notification.");
    return;
  }

  const baseUrl = site.url.endsWith("/") ? site.url.slice(0, -1) : site.url;
  const host = new URL(baseUrl).hostname;

  const explicitUrls = process.argv.slice(2).filter((arg) => arg.startsWith("http"));
  const urlSet = new Set<string>(explicitUrls);

  if (urlSet.size === 0) {
    try {
      const diffRange = process.env.INDEXNOW_DIFF_RANGE || "HEAD~1..HEAD";
      const diffOutput = execSync(`git diff --name-only ${diffRange}`, { encoding: "utf-8" });
      for (const line of diffOutput.split(/\r?\n/)) {
        const match = line.trim().match(/^content\/posts\/(?:[^/]+\/)?([^/]+)\/(?:post\.json|content\.md)$/);
        if (match?.[1]) {
          urlSet.add(`${baseUrl}/posts/${encodeURIComponent(match[1])}/`);
        }
      }
    } catch {
      console.log("IndexNow: unable to compute git diff; pass explicit URLs as arguments if needed.");
      return;
    }
  }

  const urlList = Array.from(urlSet);
  if (urlList.length === 0) {
    console.log("IndexNow: no changed post URLs detected. Skipping.");
    return;
  }

  const payload = {
    host,
    key,
    keyLocation: `${baseUrl}/${key}.txt`,
    urlList,
  };

  const response = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    console.warn(`IndexNow returned HTTP ${response.status}: ${await response.text()}`);
    return;
  }

  console.log(`IndexNow notified successfully for ${urlList.length} URL(s):`, urlList);
}

void main();
