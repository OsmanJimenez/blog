import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { APIRoute } from "astro";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { editorialService } from "@infrastructure/composition";

const fontRegular = readFileSync(
  resolve(process.cwd(), "node_modules/@fontsource/manrope/files/manrope-latin-500-normal.woff")
);
const fontBold = readFileSync(
  resolve(process.cwd(), "node_modules/@fontsource/manrope/files/manrope-latin-800-normal.woff")
);

export const GET: APIRoute = async () => {
  const site = editorialService.getSiteConfig();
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
          padding: "56px 64px",
          background: "linear-gradient(135deg, #101217 0%, #171D35 55%, #1E2C66 100%)",
          color: "#F4F6FA",
          fontFamily: "Manrope",
        },
        children: [
          {
            type: "div",
            props: {
              style: {
                display: "flex",
                alignItems: "center",
                gap: "16px",
              },
              children: [
                {
                  type: "div",
                  props: {
                    style: {
                      width: "52px",
                      height: "52px",
                      borderRadius: "14px",
                      background: "#3759EF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "22px",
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
                      color: "#A5B4FC",
                    },
                    children: hostname,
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
                flexDirection: "column",
                gap: "20px",
                maxWidth: "1020px",
              },
              children: [
                {
                  type: "div",
                  props: {
                    style: {
                      fontSize: "64px",
                      fontWeight: 800,
                      lineHeight: 1.1,
                      letterSpacing: "-0.025em",
                      color: "#FFFFFF",
                    },
                    children: site.name,
                  },
                },
                {
                  type: "div",
                  props: {
                    style: {
                      fontSize: "28px",
                      fontWeight: 500,
                      lineHeight: 1.4,
                      color: "#B4BED4",
                    },
                    children: site.description,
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
                justifyContent: "space-between",
                borderTop: "1px solid rgba(255, 255, 255, 0.14)",
                paddingTop: "24px",
                fontSize: "20px",
                color: "#9CA6BD",
              },
              children: [
                {
                  type: "span",
                  props: {
                    children: site.tagline,
                  },
                },
                {
                  type: "span",
                  props: {
                    style: { color: "#8296FF", fontWeight: 800 },
                    children: "RSS · SEO · SSG",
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
