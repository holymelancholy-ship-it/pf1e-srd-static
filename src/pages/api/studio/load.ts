import type { APIRoute } from "astro";
import fs from "node:fs/promises";
import path from "node:path";
import { ENTITY_TYPES } from "../../../content.config";

export const prerender = false;

const SLUG_RE = /^[a-z0-9_-]+$/;
const BOOK_RE = /^[a-z0-9_]+$/;

function parseFrontmatterScalar(fm: string, key: string): string {
  const match = fm.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
  if (!match) return "";
  const raw = match[1].trim();
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try {
      return String(JSON.parse(raw));
    } catch {
      return raw.slice(1, -1);
    }
  }
  return raw.replace(/^'|'$/g, "");
}

function parseFrontmatterJson(fm: string, key: string, fallback: unknown): unknown {
  const match = fm.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
  if (!match) return fallback;
  try {
    return JSON.parse(match[1].trim());
  } catch {
    return fallback;
  }
}

export const GET: APIRoute = async ({ url }) => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }

  const mode = url.searchParams.get("mode");
  const book = url.searchParams.get("book") ?? "";
  const slug = url.searchParams.get("slug") ?? "";
  const entityType = url.searchParams.get("entityType") ?? "";

  if (!BOOK_RE.test(book) || !SLUG_RE.test(slug)) {
    return new Response(JSON.stringify({ ok: false, error: "Invalid book or slug" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const contentRoot = path.resolve(process.cwd(), "src", "content");

  if (mode === "rule") {
    async function findRuleFile(dir: string, targetName: string): Promise<string | null> {
      try {
        const list = await fs.readdir(dir, { withFileTypes: true });
        for (const item of list) {
          const full = path.join(dir, item.name);
          if (item.isDirectory()) {
            const nested = await findRuleFile(full, targetName);
            if (nested) return nested;
          } else if (item.isFile() && item.name === targetName) {
            return full;
          }
        }
      } catch {
        return null;
      }
      return null;
    }
    const filePath =
      (await findRuleFile(path.join(contentRoot, "rules", book), `${slug}.md`)) ??
      path.join(contentRoot, "rules", book, `${slug}.md`);
    try {
      const text = await fs.readFile(filePath, "utf-8");
      const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
      const fm = match ? match[1] : "";
      const body = (match ? match[2] : text).trim();
      const orderRaw = Number(parseFrontmatterScalar(fm, "order"));
      return new Response(
        JSON.stringify({
          ok: true,
          record: {
            mode: "rule",
            book: parseFrontmatterScalar(fm, "book") || book,
            slug: parseFrontmatterScalar(fm, "slug") || slug,
            title: parseFrontmatterScalar(fm, "title"),
            nameEn: parseFrontmatterScalar(fm, "nameEn"),
            subtype: parseFrontmatterScalar(fm, "subtype"),
            parentSlug: parseFrontmatterJson(fm, "parentSlug", null),
            order: Number.isFinite(orderRaw) ? orderRaw : 0,
            description: parseFrontmatterScalar(fm, "description"),
            sections: parseFrontmatterJson(fm, "sections", []),
            body,
          },
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    } catch {
      return new Response(JSON.stringify({ ok: false, error: "Rule file not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (mode === "entity") {
    if (!(ENTITY_TYPES as readonly string[]).includes(entityType)) {
      return new Response(JSON.stringify({ ok: false, error: "Invalid entityType" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const filePath = path.join(contentRoot, "entries", book, entityType, `${slug}.json`);
    try {
      const data = JSON.parse(await fs.readFile(filePath, "utf-8"));
      return new Response(
        JSON.stringify({
          ok: true,
          record: {
            mode: "entity",
            book: data.book ?? book,
            entityType: data.entityType ?? entityType,
            slug: data.slug ?? slug,
            subtype: data.subtype ?? "",
            title: data.title ?? "",
            nameEn: data.nameEn ?? "",
            parentSlug: data.parentSlug ?? null,
            order: Number.isFinite(Number(data.order)) ? Number(data.order) : 0,
            description: data.description ?? "",
            body: data.body ?? "",
            details: data.details ?? {},
            sections: Array.isArray(data.sections) ? data.sections : [],
          },
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    } catch {
      return new Response(JSON.stringify({ ok: false, error: "Entity file not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  return new Response(JSON.stringify({ ok: false, error: "Invalid mode" }), {
    status: 400,
    headers: { "Content-Type": "application/json" },
  });
};
