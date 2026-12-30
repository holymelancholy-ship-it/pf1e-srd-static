import type { APIRoute } from "astro";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ENTITY_TYPES } from "../../../content.config";

export const prerender = false;

const rulePayload = z.object({
  mode: z.literal("rule"),
  book: z.string().regex(/^[a-z0-9_]+$/),
  slug: z.string().regex(/^[a-z0-9_-]+$/),
  title: z.string().min(1),
  nameEn: z.string().default(""),
  subtype: z.string().default(""),
  parentSlug: z.string().nullable().default(null),
  order: z.coerce.number().int().default(0),
  description: z.string().default(""),
  sections: z.array(z.any()).default([]),
  body: z.string().default(""),
});

const entityPayload = z.object({
  mode: z.literal("entity"),
  book: z.string().regex(/^[a-z0-9_]+$/),
  entityType: z.enum(ENTITY_TYPES),
  slug: z.string().regex(/^[a-z0-9_-]+$/),
  subtype: z.string().default(""),
  title: z.string().min(1),
  nameEn: z.string().default(""),
  parentSlug: z.string().nullable().default(null),
  order: z.coerce.number().int().default(0),
  description: z.string().default(""),
  body: z.string().default(""),
  details: z.record(z.string(), z.unknown()).default({}),
  sections: z.array(z.any()).default([]),
});

function yamlQuote(val: string): string {
  return JSON.stringify(val);
}

export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }

  const raw = await request.json();
  const parsed = z.discriminatedUnion("mode", [rulePayload, entityPayload]).safeParse(raw);
  if (!parsed.success) {
    return new Response(JSON.stringify({ ok: false, error: parsed.error.flatten() }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const data = parsed.data;
  const contentRoot = path.resolve(process.cwd(), "src", "content");

  if (data.mode === "rule") {
    const safeSub = data.subtype
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_\u0430-\u044f\u0451-]+/gi, "_")
      .replace(/^_+|_+$/g, "");
    const dir = safeSub
      ? path.join(contentRoot, "rules", data.book, safeSub)
      : path.join(contentRoot, "rules", data.book);
    await fs.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${data.slug}.md`);
    const frontmatter = [
      "---",
      `slug: ${yamlQuote(data.slug)}`,
      `book: ${yamlQuote(data.book)}`,
      `title: ${yamlQuote(data.title)}`,
      `nameEn: ${yamlQuote(data.nameEn)}`,
      `subtype: ${yamlQuote(data.subtype)}`,
      `parentSlug: ${JSON.stringify(data.parentSlug || null)}`,
      `order: ${data.order}`,
      `description: ${yamlQuote(data.description)}`,
      `sections: ${JSON.stringify(data.sections)}`,
      "---",
      "",
      data.body.trim(),
      "",
    ].join("\n");
    await fs.writeFile(filePath, frontmatter, "utf-8");
    return new Response(JSON.stringify({ ok: true, file: path.relative(process.cwd(), filePath) }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  const dir = path.join(contentRoot, "entries", data.book, data.entityType);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${data.slug}.json`);
  const record = {
    slug: data.slug,
    book: data.book,
    entityType: data.entityType,
    subtype: data.subtype,
    title: data.title,
    nameEn: data.nameEn,
    parentSlug: data.parentSlug || null,
    order: data.order,
    description: data.description,
    body: data.body,
    details: data.details,
    sections: data.sections,
  };
  await fs.writeFile(filePath, JSON.stringify(record, null, 2) + "\n", "utf-8");
  return new Response(JSON.stringify({ ok: true, file: path.relative(process.cwd(), filePath) }), {
    headers: { "Content-Type": "application/json" },
  });
};
