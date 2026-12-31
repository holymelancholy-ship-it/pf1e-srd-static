import type { APIRoute } from "astro";
import fs from "node:fs/promises";
import path from "node:path";

export const prerender = false;

interface StudioItem {
  mode: "rule" | "entity";
  book: string;
  bookAbbr: string;
  entityType: string;
  subtype: string;
  parentSlug: string | null;
  order: number;
  slug: string;
  title: string;
  nameEn: string;
  file: string;
}

function readFrontmatterValue(fm: string, key: string): string {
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

async function safeReaddir(dir: string) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function loadBookAbbrs(contentRoot: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const booksDir = path.join(contentRoot, "books");
  for (const file of await safeReaddir(booksDir)) {
    if (!file.isFile() || !file.name.endsWith(".json")) continue;
    try {
      const data = JSON.parse(await fs.readFile(path.join(booksDir, file.name), "utf-8"));
      if (data.slug) map.set(String(data.slug), String(data.abbr || data.slug));
    } catch {
      continue;
    }
  }
  return map;
}

export const GET: APIRoute = async () => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }

  const contentRoot = path.resolve(process.cwd(), "src", "content");
  const abbrs = await loadBookAbbrs(contentRoot);
  const items: StudioItem[] = [];

  async function collectMd(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await safeReaddir(dir)) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await collectMd(fullPath)));
      else if (entry.isFile() && entry.name.endsWith(".md")) out.push(fullPath);
    }
    return out;
  }

  const rulesRoot = path.join(contentRoot, "rules");
  for (const bookDir of await safeReaddir(rulesRoot)) {
    if (!bookDir.isDirectory()) continue;
    const book = bookDir.name;
    for (const full of await collectMd(path.join(rulesRoot, book))) {
      const file = { name: path.basename(full) };
      const text = await fs.readFile(full, "utf-8");
      const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const fm = fmMatch ? fmMatch[1] : "";
      const slug = file.name.slice(0, -3);
      const orderNum = Number(readFrontmatterValue(fm, "order"));
      items.push({
        mode: "rule",
        book,
        bookAbbr: abbrs.get(book) ?? book,
        entityType: "",
        subtype: readFrontmatterValue(fm, "subtype"),
        parentSlug: null,
        order: Number.isFinite(orderNum) ? orderNum : 0,
        slug,
        title: readFrontmatterValue(fm, "title") || slug,
        nameEn: readFrontmatterValue(fm, "nameEn"),
        file: path.relative(process.cwd(), full).replace(/\\/g, "/"),
      });
    }
  }

  const entriesRoot = path.join(contentRoot, "entries");
  for (const bookDir of await safeReaddir(entriesRoot)) {
    if (!bookDir.isDirectory()) continue;
    const book = bookDir.name;
    for (const typeDir of await safeReaddir(path.join(entriesRoot, book))) {
      if (!typeDir.isDirectory()) continue;
      const entityType = typeDir.name;
      for (const file of await safeReaddir(path.join(entriesRoot, book, entityType))) {
        if (!file.isFile() || !file.name.endsWith(".json")) continue;
        const full = path.join(entriesRoot, book, entityType, file.name);
        const slug = file.name.slice(0, -5);
        try {
          const data = JSON.parse(await fs.readFile(full, "utf-8"));
          const orderNum = Number(data.order);
          items.push({
            mode: "entity",
            book,
            bookAbbr: abbrs.get(book) ?? book,
            entityType,
            subtype: String(data.subtype || ""),
            parentSlug: data.parentSlug ? String(data.parentSlug) : null,
            order: Number.isFinite(orderNum) ? orderNum : 0,
            slug,
            title: String(data.title || slug),
            nameEn: String(data.nameEn || ""),
            file: path.relative(process.cwd(), full).replace(/\\/g, "/"),
          });
        } catch {
          items.push({
            mode: "entity",
            book,
            bookAbbr: abbrs.get(book) ?? book,
            entityType,
            subtype: "",
            parentSlug: null,
            order: 0,
            slug,
            title: slug,
            nameEn: "",
            file: path.relative(process.cwd(), full).replace(/\\/g, "/"),
          });
        }
      }
    }
  }

  items.sort(
    (a, b) =>
      a.book.localeCompare(b.book) ||
      a.order - b.order ||
      a.slug.localeCompare(b.slug)
  );
  return new Response(JSON.stringify({ ok: true, items }), {
    headers: { "Content-Type": "application/json" },
  });
};
