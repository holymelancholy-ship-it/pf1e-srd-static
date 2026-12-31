import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

export const ENTITY_TYPES = [
  "class",
  "class_feature",
  "rage_power",
  "rogue_talent",
  "ranger_style",
  "bloodline",
  "skill",
  "familiar",
  "animal_companion",
  "arcane_school",
  "school_power",
  "channel_energy",
  "race",
  "heritage",
  "race_trait",
  "domain",
  "subdomain",
  "inquisition",
  "spell",
  "feat",
  "creature",
  "item",
] as const;

export const sectionSchema: z.ZodType<SectionNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    nameEn: z.string().default(""),
    body: z.string().default(""),
    sections: z.array(sectionSchema).default([]),
  })
);

export type SectionNode = {
  id: string;
  title: string;
  nameEn?: string;
  body?: string;
  sections?: SectionNode[];
};

const books = defineCollection({
  loader: glob({ pattern: "*.json", base: "./src/content/books" }),
  schema: z.object({
    slug: z.string().regex(/^[a-z0-9_]+$/),
    title: z.string().min(1),
    engTitle: z.string().min(1),
    abbr: z.string().min(1).max(16),
    group: z.enum(["rulebook", "bestiary", "adventure_path", "player_companion", "campaign_setting", "module", "society", "other"]),
    year: z.number().int().min(1970).max(2100),
    sectionOrder: z.array(z.string()).optional(),
  }),
});

const rules = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/rules" }),
  schema: z.object({
    slug: z.string().regex(/^[a-z0-9_-]+$/),
    book: z.string().regex(/^[a-z0-9_]+$/),
    title: z.string().min(1),
    nameEn: z.string().default(""),
    subtype: z.string().default(""),
    parentSlug: z.string().nullable().default(null),
    order: z.number().int().default(0),
    description: z.string().default(""),
    sections: z.array(sectionSchema).default([]),
  }),
});

const entries = defineCollection({
  loader: glob({ pattern: "*/*/*.json", base: "./src/content/entries" }),
  schema: z.object({
    slug: z.string().regex(/^[a-z0-9_-]+$/),
    book: z.string().regex(/^[a-z0-9_]+$/),
    entityType: z.enum(ENTITY_TYPES),
    subtype: z.string().default(""),
    title: z.string().min(1),
    nameEn: z.string().default(""),
    parentSlug: z.string().nullable().default(null),
    order: z.number().int().default(0),
    description: z.string().default(""),
    body: z.string().default(""),
    details: z.record(z.string(), z.unknown()).default({}),
    sections: z.array(sectionSchema).default([]),
  }),
});

export const collections = { books, rules, entries };
