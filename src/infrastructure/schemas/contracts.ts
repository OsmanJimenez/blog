import { z } from "zod";
import { POST_TYPES, PUBLICATION_STATUSES } from "@domain/entities";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SAFE_CSS_LENGTH_REGEX = /^[0-9]+(?:\.[0-9]+)?(?:px|rem|em|ch|%)$/;
const SAFE_FONT_FAMILY_REGEX = /^[a-zA-Z0-9\s,'"-]+$/;
const SAFE_URL_REGEX = /^https?:\/\/.+/i;
const SAFE_RELATIVE_OR_URL_REGEX = /^(?:\/[^\s]*|https?:\/\/[^\s]+)$/i;

export const safeExternalUrlSchema = z
  .url("Debe ser una URL válida.")
  .refine((val) => SAFE_URL_REGEX.test(val), "Solo se permiten URLs con protocolo http:// o https://.");

export const slugSchema = z
  .string()
  .min(2, "El slug debe tener al menos 2 caracteres.")
  .max(120, "El slug no puede superar los 120 caracteres.")
  .regex(SLUG_REGEX, "El slug debe estar en kebab-case (solo minúsculas, números y guiones).");

export const authorSchema = z
  .object({
    $schema: z.string().optional(),
    id: slugSchema,
    slug: slugSchema,
    name: z.string().min(2).max(100),
    role: z.string().min(2).max(120),
    bio: z.string().min(10).max(500),
    avatar: z
      .string()
      .refine((v) => SAFE_RELATIVE_OR_URL_REGEX.test(v), "El avatar debe ser una ruta relativa válida o URL https.")
      .nullable()
      .default(null),
    website: safeExternalUrlSchema.nullable().default(null),
    social: z
      .object({
        github: safeExternalUrlSchema.optional(),
        x: safeExternalUrlSchema.optional(),
        linkedin: safeExternalUrlSchema.optional(),
        mastodon: safeExternalUrlSchema.optional(),
      })
      .strict()
      .default({}),
  })
  .strict();

export const categorySchema = z
  .object({
    $schema: z.string().optional(),
    id: slugSchema,
    slug: slugSchema,
    name: z.string().min(2).max(80),
    description: z.string().min(10).max(260),
    icon: z.string().min(2).max(40).regex(/^[a-z0-9-]+$/, "El nombre del icono debe estar en kebab-case."),
    color: z.string().regex(HEX_COLOR_REGEX, "El color debe ser un hexadecimal válido (#RGB o #RRGGBB)."),
    order: z.number().int().min(0).max(999).default(100),
  })
  .strict();

export const tagSchema = z
  .object({
    $schema: z.string().optional(),
    id: slugSchema,
    slug: slugSchema,
    name: z.string().min(1).max(60),
    description: z.string().min(5).max(220),
  })
  .strict();

export const postCoverSchema = z
  .object({
    src: z.string().min(1, "La ruta de la portada es obligatoria."),
    alt: z.string().min(5, "El texto alternativo de la portada debe describir la imagen.").max(220),
    caption: z.string().max(240).optional(),
    credit: z.string().max(160).optional(),
  })
  .strict();

export const postSourceSchema = z
  .object({
    title: z.string().min(2).max(180),
    url: safeExternalUrlSchema,
  })
  .strict();

export const postSeoOverrideSchema = z
  .object({
    title: z.string().min(5).max(120).optional(),
    description: z.string().min(20).max(200).optional(),
    canonicalUrl: safeExternalUrlSchema.optional(),
    noindex: z.boolean().optional(),
  })
  .strict();

const isoDatetimeSchema = z.string().refine(
  (value) => !Number.isNaN(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value),
  "La fecha debe estar en formato ISO 8601 válido (ej. 2026-04-10T10:00:00-05:00)."
);

export const postJsonSchema = z
  .object({
    $schema: z.string().optional(),
    id: slugSchema,
    slug: slugSchema,
    title: z.string().min(5, "El título debe tener al menos 5 caracteres.").max(140),
    description: z.string().min(20, "La descripción debe tener al menos 20 caracteres.").max(280),
    author: z.string().regex(/^authors\/[a-z0-9-]+\.json$/, "La referencia de autor debe tener el formato 'authors/<id>.json'."),
    category: z.string().regex(/^categories\/[a-z0-9-]+\.json$/, "La referencia de categoría debe tener el formato 'categories/<id>.json'."),
    tags: z
      .array(z.string().regex(/^tags\/[a-z0-9-]+\.json$/, "Cada etiqueta debe tener el formato 'tags/<id>.json'."))
      .min(1, "La publicación debe tener al menos una etiqueta.")
      .max(8, "La publicación no debe superar las 8 etiquetas."),
    content: z.string().regex(/^\.\/[a-zA-Z0-9._/-]+\.md$/, "El archivo de contenido debe ser una ruta relativa .md (ej. './content.md')."),
    cover: postCoverSchema.nullable().optional().default(null),
    type: z.enum(POST_TYPES),
    status: z.enum(PUBLICATION_STATUSES),
    featured: z.boolean().default(false),
    publishedAt: isoDatetimeSchema.nullable().default(null),
    updatedAt: isoDatetimeSchema.nullable().default(null),
    sources: z.array(postSourceSchema).default([]),
    seo: postSeoOverrideSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if ((data.status === "published" || data.status === "scheduled") && !data.publishedAt) {
      ctx.addIssue({
        code: "custom",
        path: ["publishedAt"],
        message: `Una publicación con estado '${data.status}' requiere una fecha 'publishedAt' válida.`,
      });
    }

    if (data.publishedAt && data.updatedAt) {
      if (Date.parse(data.updatedAt) < Date.parse(data.publishedAt)) {
        ctx.addIssue({
          code: "custom",
          path: ["updatedAt"],
          message: "'updatedAt' no puede ser anterior a 'publishedAt'.",
        });
      }
    }

    const uniqueTags = new Set(data.tags);
    if (uniqueTags.size !== data.tags.length) {
      ctx.addIssue({
        code: "custom",
        path: ["tags"],
        message: "No se permiten referencias de etiquetas duplicadas en la misma publicación.",
      });
    }
  });

const navItemSchema = z
  .object({
    label: z.string().min(1).max(40),
    href: z.string().refine((v) => SAFE_RELATIVE_OR_URL_REGEX.test(v), "Href debe ser una ruta interna o URL https."),
  })
  .strict();

const adSlotConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    slotId: z.string().nullable().default(null),
  })
  .strict();

export const siteConfigSchema = z
  .object({
    $schema: z.string().optional(),
    name: z.string().min(2).max(80),
    shortName: z.string().min(2).max(24),
    tagline: z.string().min(5).max(180),
    description: z.string().min(20).max(280),
    url: safeExternalUrlSchema,
    language: z.string().min(2).max(10),
    locale: z.string().min(2).max(15),
    timezone: z.string().min(2).max(60),
    identity: z
      .object({
        logo: z.string().startsWith("/"),
        favicon: z.string().startsWith("/"),
        socialImage: z.string().startsWith("/"),
      })
      .strict(),
    navigation: z.array(navItemSchema).min(1).max(8),
    footer: z
      .object({
        secondaryLinks: z.array(navItemSchema),
        externalLinks: z.array(navItemSchema),
      })
      .strict(),
    posts: z
      .object({
        pageSize: z.number().int().min(4).max(48),
        homeRecentLimit: z.number().int().min(3).max(24),
        relatedLimit: z.number().int().min(1).max(8),
      })
      .strict(),
    features: z
      .object({
        search: z.boolean(),
        darkMode: z.boolean(),
        readingTime: z.boolean(),
        tableOfContents: z.boolean(),
        relatedPosts: z.boolean(),
        rss: z.boolean(),
      })
      .strict(),
    integrations: z
      .object({
        analytics: z
          .object({
            enabled: z.boolean(),
            cloudflareWebAnalyticsToken: z.string().nullable().default(null),
            googleSearchConsoleVerification: z.string().nullable().default(null),
            bingWebmasterVerification: z.string().nullable().default(null),
          })
          .strict(),
        crawlers: z
          .object({
            allowAiTraining: z.boolean().default(false),
            indexNowKey: z.string().nullable().default(null),
          })
          .strict()
          .default({ allowAiTraining: false, indexNowKey: null }),
        advertising: z
          .object({
            enabled: z.boolean(),
            provider: z.string().min(1),
            clientId: z.string().nullable().default(null),
            adsTxt: z.string().nullable().default(null),
            slots: z
              .object({
                inFeed: adSlotConfigSchema,
                articleInline: adSlotConfigSchema,
                articleEnd: adSlotConfigSchema,
                sidebar: adSlotConfigSchema,
              })
              .strict(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

const themePaletteSchema = z
  .object({
    primary: z.string().regex(HEX_COLOR_REGEX),
    primaryForeground: z.string().regex(HEX_COLOR_REGEX),
    accent: z.string().regex(HEX_COLOR_REGEX),
    background: z.string().regex(HEX_COLOR_REGEX),
    foreground: z.string().regex(HEX_COLOR_REGEX),
    surface: z.string().regex(HEX_COLOR_REGEX),
    surfaceSubtle: z.string().regex(HEX_COLOR_REGEX),
    muted: z.string().regex(HEX_COLOR_REGEX),
    border: z.string().regex(HEX_COLOR_REGEX),
    success: z.string().regex(HEX_COLOR_REGEX),
    warning: z.string().regex(HEX_COLOR_REGEX),
    danger: z.string().regex(HEX_COLOR_REGEX),
  })
  .strict();

export const themeConfigSchema = z
  .object({
    $schema: z.string().optional(),
    defaultMode: z.enum(["light", "dark", "system"]),
    typography: z
      .object({
        heading: z.string().regex(SAFE_FONT_FAMILY_REGEX),
        body: z.string().regex(SAFE_FONT_FAMILY_REGEX),
        article: z.string().regex(SAFE_FONT_FAMILY_REGEX),
        code: z.string().regex(SAFE_FONT_FAMILY_REGEX),
      })
      .strict(),
    radius: z.string().regex(SAFE_CSS_LENGTH_REGEX),
    density: z.enum(["compact", "comfortable", "spacious"]),
    layout: z
      .object({
        maxWidth: z.string().regex(SAFE_CSS_LENGTH_REGEX),
        articleWidth: z.string().regex(SAFE_CSS_LENGTH_REGEX),
      })
      .strict(),
    light: themePaletteSchema,
    dark: themePaletteSchema,
  })
  .strict();

export const redirectsConfigSchema = z
  .object({
    $schema: z.string().optional(),
    redirects: z.array(
      z
        .object({
          from: z.string().startsWith("/", "La ruta origen debe comenzar con '/'."),
          to: z
            .string()
            .refine((v) => SAFE_RELATIVE_OR_URL_REGEX.test(v), "El destino debe ser una ruta interna o URL https."),
          status: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
        })
        .strict()
    ),
  })
  .strict();

export type RawPostJson = z.infer<typeof postJsonSchema>;
export type RawAuthorJson = z.infer<typeof authorSchema>;
export type RawCategoryJson = z.infer<typeof categorySchema>;
export type RawTagJson = z.infer<typeof tagSchema>;
