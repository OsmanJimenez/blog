import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import remarkRehype from "remark-rehype";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeExpressiveCode from "rehype-expressive-code";
import rehypeStringify from "rehype-stringify";
import { visit } from "unist-util-visit";
import { toString as hastToString } from "hast-util-to-string";
interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  data?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
}

interface HastElement extends HastNode {
  type: "element";
  tagName: string;
  properties: Record<string, unknown>;
  children: HastNode[];
}

interface HastRoot extends HastNode {
  type: "root";
  children: HastNode[];
}

type MdastRoot = HastNode;
import type { TocHeading } from "@domain/entities";
import type { OptimizedAsset } from "@infrastructure/content/media-optimizer";

export interface MarkdownProcessOptions {
  resolveImage?: (relativeSrc: string) => Promise<OptimizedAsset | null>;
  /** Portable feed output uses the same sanitized AST with absolute URLs, not interactive code chrome. */
  feedBaseUrl?: string;
}

export interface MarkdownProcessResult {
  readonly html: string;
  readonly headings: readonly TocHeading[];
}

const CALLOUT_LABELS: Record<string, string> = {
  note: "Nota",
  info: "Información",
  tip: "Consejo",
  warning: "Advertencia",
  caution: "Precaución",
};

interface DirectiveNode {
  type: string;
  name?: string;
  attributes?: Record<string, string | null | undefined>;
  data?: Record<string, unknown>;
  children?: unknown[];
}

function remarkCallouts() {
  return (tree: MdastRoot) => {
    visit(tree, (node) => {
      const candidate = node as unknown as DirectiveNode;
      if (candidate.type !== "containerDirective") return;

      const kind = (candidate.name ?? "note").toLowerCase();
      if (!(kind in CALLOUT_LABELS)) return;

      const customTitle = candidate.attributes?.title;
      const label = customTitle && customTitle.trim().length > 0 ? customTitle.trim() : CALLOUT_LABELS[kind];

      candidate.data = candidate.data ?? {};
      candidate.data.hName = "aside";
      candidate.data.hProperties = {
        className: ["callout", `callout-${kind}`],
        "data-callout": kind,
        role: "note",
      };

      const titleParagraph = {
        type: "paragraph",
        data: {
          hName: "p",
          hProperties: { className: ["callout-title"] },
        },
        children: [{ type: "text", value: label }],
      };

      candidate.children = [titleParagraph, ...(candidate.children ?? [])];
    });
  };
}

/**
 * Copies `code.data.meta` into a temporary attribute before sanitization so
 * Expressive Code keeps fence metadata (e.g., `title="example.ts"`, `{2}`) after rehype-sanitize.
 */
function rehypePreserveCodeMetaBeforeSanitize() {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: HastElement) => {
      if (node.tagName === "code" && node.data && typeof node.data.meta === "string") {
        node.properties = node.properties ?? {};
        node.properties["dataCodeMeta"] = node.data.meta;
      }
    });
  };
}

function rehypeRestoreCodeMetaAfterSanitize() {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: HastElement) => {
      if (node.tagName === "code" && node.properties && typeof node.properties["dataCodeMeta"] === "string") {
        node.data = { ...(node.data ?? {}), meta: node.properties["dataCodeMeta"] };
        delete node.properties["dataCodeMeta"];
      }
    });
  };
}

function rehypeExtractHeadings(headings: TocHeading[]) {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: HastElement) => {
      if (node.tagName !== "h2" && node.tagName !== "h3") return;
      const id = node.properties?.id;
      if (typeof id !== "string" || !id) return;
      const text = hastToString(node as Parameters<typeof hastToString>[0]).trim();
      if (!text) return;
      headings.push({
        depth: node.tagName === "h2" ? 2 : 3,
        slug: id,
        text,
      });
    });
  };
}

function rehypeEnhanceLinksAndTables() {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: HastElement, index, parent: HastNode | undefined) => {
      if (node.tagName === "a" && typeof node.properties?.href === "string") {
        const href = node.properties.href;
        if (href.startsWith("http://") || href.startsWith("https://")) {
          node.properties.target = "_blank";
          node.properties.rel = "noopener noreferrer";
        }
      }

      if (node.tagName === "input" && node.properties?.type === "checkbox") {
        node.properties.ariaLabel = node.properties.checked ? "Elemento completado" : "Elemento pendiente";
      }

      if (node.tagName === "table" && parent?.children && typeof index === "number") {
        const wrapper: HastElement = {
          type: "element",
          tagName: "div",
          properties: { className: ["table-scroll-wrapper"], tabIndex: 0 },
          children: [node],
        };
        parent.children[index] = wrapper;
      }
    });
  };
}

function rehypeResolveImages(resolveImage?: MarkdownProcessOptions["resolveImage"]) {
  return async (tree: HastRoot) => {
    const tasks: Array<Promise<void>> = [];

    visit(tree, "element", (node: HastElement) => {
      if (node.tagName !== "img") return;
      const src = node.properties?.src;
      if (typeof src !== "string") return;

      node.properties = node.properties ?? {};
      node.properties.loading = "lazy";
      node.properties.decoding = "async";

      if (resolveImage && (src.startsWith("./") || (!src.includes("://") && !src.startsWith("/")))) {
        tasks.push(
          resolveImage(src).then((asset) => {
            if (!asset) return;
            node.properties.src = asset.publicUrl;
            node.properties.width = asset.width;
            node.properties.height = asset.height;
          })
        );
      }
    });

    await Promise.all(tasks);
  };
}

/**
 * RSS clients render without the site's CSS or JavaScript. Retain the actual
 * code and language plus any real title, with no copy buttons, scripts or
 * per-post theme styles. Resolve links at the article URL, not at /rss.xml.
 */
function rehypePortableFeed(baseUrl: string) {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: HastElement, index, parent: HastNode | undefined) => {
      const attr = node.tagName === "a" ? "href" : node.tagName === "img" ? "src" : null;
      if (attr && typeof node.properties?.[attr] === "string") {
        try {
          const url = new URL(node.properties[attr], baseUrl);
          if (["https:", "http:"].includes(url.protocol) || (attr === "href" && url.protocol === "mailto:")) {
            if (!/^(https?:\/\/|mailto:)/i.test(node.properties[attr])) {
              node.properties[attr] = url.href;
            }
          } else {
            delete node.properties[attr];
          }
        } catch {
          delete node.properties[attr];
        }
      }

      if (node.tagName === "pre" && parent?.children && typeof index === "number") {
        const code = node.children.find((child) => child.tagName === "code");
        const meta = code?.data?.meta;
        if (typeof meta === "string") {
          const match = meta.match(/(?:^|\s)title=(?:"([^"]*)"|'([^']*)'|([^\s]+))/);
          const title = match?.[1] ?? match?.[2] ?? match?.[3];
          if (title) {
            parent.children[index] = {
              type: "element", tagName: "figure", properties: {}, children: [
                { type: "element", tagName: "figcaption", properties: {}, children: [{ type: "text", value: title }] },
                node,
              ],
            };
          }
        }
      }

      // Portable, textual representation for task-list checkboxes. Some RSS
      // clients strip form elements, so retain the status in visible text.
      if (node.tagName === "input" && node.properties?.type === "checkbox" &&
          parent?.children && typeof index === "number") {
        const checked = node.properties.checked === true;
        parent.children[index] = {
          type: "element", tagName: "span",
          properties: { ariaLabel: checked ? "Elemento completado" : "Elemento pendiente" },
          children: [{ type: "text", value: checked ? "☑" : "☐" }],
        };
      }
    });
  };
}

const sanitizeSchema = {
  ...defaultSchema,
  clobberPrefix: "",
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "aside",
    "figure",
    "figcaption",
    "section",
  ],
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className", "id", "role"],
    aside: ["className", "data*", "role"],
    code: [...(defaultSchema.attributes?.code ?? []), "className", "dataCodeMeta"],
    a: [...(defaultSchema.attributes?.a ?? []), "className", "ariaLabel", "ariaHidden", "tabIndex"],
    img: ["src", "alt", "title", "width", "height", "loading", "decoding"],
    input: ["type", "checked", "disabled"],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
    src: ["http", "https"],
  },
};

export async function processMarkdown(
  markdown: string,
  options: MarkdownProcessOptions = {}
): Promise<MarkdownProcessResult> {
  const headings: TocHeading[] = [];

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkCallouts)
    .use(remarkRehype, { allowDangerousHtml: false })
    .use(rehypeSlug)
    .use(rehypeExtractHeadings, headings)
    .use(rehypePreserveCodeMetaBeforeSanitize)
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeRestoreCodeMetaAfterSanitize)
    .use(rehypeAutolinkHeadings, {
      behavior: "append",
      properties: {
        className: ["heading-anchor"],
        ariaLabel: "Enlace a esta sección",
      },
      content: {
        type: "text",
        value: "#",
      },
    })
    .use(rehypeResolveImages, options.resolveImage)
    .use(rehypeEnhanceLinksAndTables);

  if (options.feedBaseUrl) {
    processor.use(rehypePortableFeed, options.feedBaseUrl);
  } else {
    processor.use(rehypeExpressiveCode, {
      themes: ["github-light", "github-dark-dimmed"],
      themeCssSelector: (theme) => `[data-theme='${theme.type}']`,
      styleOverrides: {
        borderRadius: "0.5rem",
        codeFontFamily: "var(--font-code)",
      },
    });
  }

  const file = await processor.use(rehypeStringify).process(markdown);

  return {
    html: String(file),
    headings,
  };
}
