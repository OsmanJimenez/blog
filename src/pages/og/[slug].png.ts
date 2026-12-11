import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { APIRoute } from "astro";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { editorialService } from "@infrastructure/composition";

// Load local WOFF fonts once per build (no network calls, deterministic builds)
const fontRegular = readFileSync(
  resolve(process.cwd(), "node_modules/@fontsource/manrope/files/manrope-latin-500-normal.woff")
);
const fontBold = readFileSync(
  resolve(process.cwd(), "node_modules/@fontsource/manrope/files/manrope-latin-800-normal.woff")
);

export async function getStaticPaths() {
  const posts = await editorialService.getPublicPosts();
  return posts.map((post) => ({
    params: { slug: post.slug },
    props: { post },
  }));
}

export const GET: APIRoute = async ({ props }) => {
  const site = editorialService.getSiteConfig();
  const post = props.post as Awaited<ReturnType<typeof editorialService.getPublicPosts>>[number];

  const titleText = post.title.length > 95 ? `${post.title.slice(0, 92).trim()}…` : post.title;
  const titleFontSize = titleText.length > 68 ? 46 : titleText.length > 48 ? 54 : 60;
  const hostname = new URL(site.url).hostname;

  const svg = await satori(
    {
      type: "div",
      props: {
        style: {
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "52px 60px",
          background: "linear-gradient(135deg, #101217 0%, #171D35 55%, #1E2C66 100%)",
          color: "#F4F6FA",
          fontFamily: "Manrope",
        },
        children: [
          // Top row: Brand + Category badge
          {
            type: "div",
            props: {
              style: {
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
              },
              children: [
                {
                  type: "div",
                  props: {
                    style: {
                      display: "flex",
                      alignItems: "center",
                      gap: "14px",
                    },
                    children: [
                      {
                        type: "div",
                        props: {
                          style: {
                            width: "44px",
                            height: "44px",
                            borderRadius: "12px",
                            background: "#3759EF",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "20px",
                            fontWeight: 800,
                            color: "#FFFFFF",
                          },
                          children: site.shortName.slice(0, 2).toUpperCase(),
                        },
                      },
                      {
                        type: "span",
                        props: {
                          style: {
                            fontSize: "24px",
                            fontWeight: 800,
                            color: "#F4F6FA",
                          },
                          children: site.name,
                        },
                      },
                    ],
                  },
                },
                {
                  type: "div",
                  props: {
                    style: {
                      display: "flex",
                      alignItems: "center",
                      padding: "8px 18px",
                      borderRadius: "999px",
                      background: "rgba(130, 150, 255, 0.16)",
                      border: "1px solid rgba(130, 150, 255, 0.35)",
                      color: "#A5B4FC",
                      fontSize: "18px",
                      fontWeight: 800,
                    },
                    children: post.category.name,
                  },
                },
              ],
            },
          },
          // Middle: Title + brief description
          {
            type: "div",
            props: {
              style: {
                display: "flex",
                flexDirection: "column",
                gap: "18px",
                maxWidth: "1040px",
              },
              children: [
                {
                  type: "div",
                  props: {
                    style: {
                      fontSize: `${titleFontSize}px`,
                      fontWeight: 800,
                      lineHeight: 1.14,
                      letterSpacing: "-0.02em",
                      color: "#FFFFFF",
                    },
                    children: titleText,
                  },
                },
                {
                  type: "div",
                  props: {
                    style: {
                      fontSize: "24px",
                      fontWeight: 500,
                      lineHeight: 1.4,
                      color: "#B4BED4",
                    },
                    children:
                      post.description.length > 135
                        ? `${post.description.slice(0, 132).trim()}…`
                        : post.description,
                  },
                },
              ],
            },
          },
          // Footer: Author + reading time + hostname
          {
            type: "div",
            props: {
              style: {
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                borderTop: "1px solid rgba(255, 255, 255, 0.14)",
                paddingTop: "22px",
                fontSize: "20px",
                color: "#9CA6BD",
              },
              children: [
                {
                  type: "span",
                  props: {
                    children: `${post.author.name} · ${post.readingMetrics.minutes} min de lectura`,
                  },
                },
                {
                  type: "span",
                  props: {
                    style: { color: "#8296FF", fontWeight: 800 },
                    children: hostname,
                  },
                },
              ],
            },
          },
        ],
      },
    } as Parameters<typeof satori>[0],
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Manrope", data: fontRegular, weight: 500, style: "normal" },
        { name: "Manrope", data: fontBold, weight: 800, style: "normal" },
      ],
    }
  );

  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1200 },
  });
  const pngBuffer = resvg.render().asPng();

  return new Response(new Uint8Array(pngBuffer), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
