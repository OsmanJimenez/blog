import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import {
  authorSchema,
  categorySchema,
  postJsonSchema,
  redirectsConfigSchema,
  siteConfigSchema,
  tagSchema,
  themeConfigSchema,
} from "../src/infrastructure/schemas/contracts";

const schemasDir = resolve(process.cwd(), "schemas");
mkdirSync(schemasDir, { recursive: true });

const targets = [
  { name: "author.schema.json", schema: authorSchema, title: "Author Entity" },
  { name: "category.schema.json", schema: categorySchema, title: "Category Entity" },
  { name: "tag.schema.json", schema: tagSchema, title: "Tag Entity" },
  { name: "post.schema.json", schema: postJsonSchema, title: "Post Editorial Contract" },
  { name: "site.schema.json", schema: siteConfigSchema, title: "Site Configuration" },
  { name: "theme.schema.json", schema: themeConfigSchema, title: "Theme Configuration" },
  { name: "redirects.schema.json", schema: redirectsConfigSchema, title: "Redirects Configuration" },
] as const;

for (const target of targets) {
  const jsonSchema = z.toJSONSchema(target.schema, {
    target: "draft-2020-12",
    unrepresentable: "any",
  });

  const enriched = {
    title: target.title,
    ...jsonSchema,
  };

  const outPath = resolve(schemasDir, target.name);
  writeFileSync(outPath, `${JSON.stringify(enriched, null, 2)}\n`, "utf-8");
  console.log(`Generated ${outPath}`);
}
