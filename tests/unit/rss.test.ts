import { getRssString } from "@astrojs/rss";
import { describe, expect, it } from "vitest";
import type { Post } from "@domain/entities";
import { processMarkdown } from "@infrastructure/markdown/processor";
import {
  buildFeedChannelMetadata,
  buildFeedContent,
  buildFeedItemMetadata,
} from "@infrastructure/feed/rss-content";
import { FileConfigRepository } from "@infrastructure/configuration/file-config-repository";

const canonical = "https://blog.osmanjimenez.dev/posts/demo/";
const post: Post = {
  id: "demo",
  slug: "demo",
  title: "Demo & artículo",
  description: "Resumen original",
  author: {
    id: "team",
    slug: "team",
    name: "Equipo & edición",
    role: "",
    bio: "",
    avatar: null,
    website: null,
    social: {},
  },
  category: {
    id: "software",
    slug: "software",
    name: "Software",
    description: "",
    order: 1,
    icon: "",
    color: "",
  },
  tags: [],
  type: "guide",
  status: "published",
  featured: false,
  publishedAt: "2027-01-01T05:00:00-05:00",
  updatedAt: "2027-01-01T06:10:00-05:00",
  cover: {
    src: "/media/posts/demo/cover.webp",
    cardSrc: "/media/posts/demo/cover-card.webp",
    alt: 'A & B "imagen"',
    width: 800,
    height: 450,
    credit: "Original & edición",
    caption: "Portada",
  },
  sources: [{ title: "Fuente & razón", url: "https://example.org/docs?a=1&b=2" }],
  html: "<p>Texto íntegro.</p>",
  headings: [],
  readingMetrics: { minutes: 1, wordCount: 2 },
};

describe("Full RSS content", () => {
  it("uses the sanitized real Markdown pipeline with portable code and absolute links/images", async () => {
    const markdown = [
      "## Encabezado",
      "",
      "Texto [interno](/posts/otro/) [ancla](#encabezado) [relativo](../otro/) y [externo](https://example.org/?a=1&b=2).",
      "",
      '![Imagen & texto](./figure.png "Título")',
      "",
      "> Cita original",
      "",
      ":::note",
      "Nota útil.",
      ":::",
      "",
      "- [x] Hecho",
      "- [ ] Pendiente",
      "",
      "| A | B |",
      "|---|---|",
      "| cero | uno |",
      "",
      '```html title="demo.html"',
      '<a href="/demo">A & B</a>]]></item>',
      "```",
      "",
      "[Bloqueado](javascript:alert(1)) <script>unsafe()</script>",
    ].join("\n");
    const result = await processMarkdown(markdown, {
      feedBaseUrl: canonical,
      resolveImage: async () => ({
        publicUrl: "/media/posts/demo/figure.webp",
        cardUrl: "/media/posts/demo/figure-card.webp",
        width: 123,
        height: 77,
      }),
    });
    const html = result.html;
    expect(html).toContain('href="https://blog.osmanjimenez.dev/posts/otro/"');
    expect(html).toContain('href="https://blog.osmanjimenez.dev/posts/demo/#encabezado"');
    expect(html).toContain('src="https://blog.osmanjimenez.dev/media/posts/demo/figure.webp"');
    expect(html).toContain('width="123"');
    expect(html).toContain('height="77"');
    expect(html).toContain("<blockquote>");
    expect(html).toContain("Nota útil.");
    expect(html).toContain("☑");
    expect(html).toContain("☐");
    expect(html).toContain("<table>");
    expect(html).toContain("<figcaption>demo.html</figcaption>");
    expect(html).toContain('<pre><code class="language-html">');
    expect(html).toContain("item>");
    expect(html).toContain('&#x3C;a href="/demo">A &#x26; B&#x3C;/a>]]>&#x3C;/item>');
    expect(html).not.toContain("expressive-code");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("javascript:");
  });

  it("keeps article HTML separate from summary, emits truthful creator and media, and safely encodes XML", async () => {
    const site = new FileConfigRepository(process.cwd()).getSiteConfig();
    const rich: Post = {
      ...post,
      html: "<p>Texto íntegro &amp; adicional.</p><pre><code>&lt;/item&gt; ]]&gt;</code></pre>",
    };
    const content = buildFeedContent(rich, canonical);
    expect(content).toContain('alt="A &amp; B &quot;imagen&quot;"');
    expect(content).toContain("Crédito: Original &amp; edición");
    expect(content).toContain(rich.html);
    expect(content).toContain("Fuentes y referencias");
    expect(content).toContain('href="https://example.org/docs?a=1&amp;b=2"');
    const xml = await getRssString({
      title: site.name,
      description: site.description,
      site: site.url,
      xmlns: {
        atom: "http://www.w3.org/2005/Atom",
        media: "http://search.yahoo.com/mrss/",
        dc: "http://purl.org/dc/elements/1.1/",
      },
      customData: buildFeedChannelMetadata(site),
      items: [
        {
          title: rich.title,
          link: canonical,
          description: rich.description,
          pubDate: new Date(rich.publishedAt!),
          content,
          categories: ["Software"],
          customData: buildFeedItemMetadata(rich, site.url),
        },
      ],
    });
    expect(xml).toContain('xmlns:content="http://purl.org/rss/1.0/modules/content/"');
    expect(xml).toContain("<description>Resumen original</description>");
    expect(xml).toContain("<content:encoded>&lt;figure&gt;");
    expect(xml).toContain("&amp;lt;/item&amp;gt; ]]&amp;gt;");
    expect(xml).toContain(
      '<guid isPermaLink="true">https://blog.osmanjimenez.dev/posts/demo/</guid>'
    );
    expect(xml).toContain("<dc:creator>Equipo &amp; edición</dc:creator>");
    expect(xml).not.toContain("<author>");
    expect(xml).toContain('type="image/webp" width="800" height="450"');
    expect(xml).toContain("<atom:updated>2027-01-01T11:10:00.000Z</atom:updated>");
    expect(xml).toContain("<atom:logo>https://blog.osmanjimenez.dev/identity/logo.svg</atom:logo>");
    expect(xml.match(/<item>/g)).toHaveLength(1);
    expect(xml.match(/<\/item>/g)).toHaveLength(1);
  });

  it("does not guess external image MIME/dimensions; keeps the real existing OG fallback", () => {
    const remote = { ...post, cover: { src: "https://example.org/a.png", alt: "Imagen externa" } };
    const remoteMeta = buildFeedItemMetadata(remote, "https://blog.osmanjimenez.dev");
    expect(remoteMeta).toContain('<media:content url="https://example.org/a.png" medium="image">');
    expect(remoteMeta).not.toContain("width=");
    expect(remoteMeta).not.toContain('type="image/');
    const fallback = buildFeedItemMetadata(
      { ...post, cover: null },
      "https://blog.osmanjimenez.dev"
    );
    expect(fallback).toContain(
      '<media:content url="https://blog.osmanjimenez.dev/og/demo.png" medium="image" type="image/png" width="1200" height="630">'
    );
  });
});
