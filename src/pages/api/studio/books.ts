import type { APIRoute } from "astro";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const prerender = false;

const bookSchema = z.object({
  slug: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string().min(1),
  engTitle: z.string().min(1),
  abbr: z.string().min(1).max(16),
  group: z.string().min(1),
  year: z.coerce.number().int().min(1970).max(2100),
});

export const GET: APIRoute = async () => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }
  const booksDir = path.resolve(process.cwd(), "src", "content", "books");
  await fs.mkdir(booksDir, { recursive: true });
  const entries = await fs.readdir(booksDir, { withFileTypes: true });
  const books = [];
  for (const item of entries) {
    if (!item.isFile() || !item.name.endsWith(".json")) continue;
    const raw = await fs.readFile(path.join(booksDir, item.name), "utf-8");
    try {
      books.push(bookSchema.parse(JSON.parse(raw)));
    } catch {
      continue;
    }
  }
  books.sort((a, b) => a.year - b.year || a.slug.localeCompare(b.slug));
  return new Response(JSON.stringify({ ok: true, books }), {
    headers: { "Content-Type": "application/json" },
  });
};

export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }
  const payload = await request.json();
  const list = Array.isArray(payload) ? payload : [payload];
  const parsed = z.array(bookSchema).min(1).safeParse(list);
  if (!parsed.success) {
    return new Response(JSON.stringify({ ok: false, error: parsed.error.flatten() }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const contentRoot = path.resolve(process.cwd(), "src", "content");
  const booksDir = path.join(contentRoot, "books");
  await fs.mkdir(booksDir, { recursive: true });

  const written: string[] = [];
  for (const book of parsed.data) {
    const filePath = path.join(booksDir, `${book.slug}.json`);
    await fs.writeFile(filePath, JSON.stringify(book, null, 2) + "\n", "utf-8");
    await fs.mkdir(path.join(contentRoot, "rules", book.slug), { recursive: true });
    await fs.mkdir(path.join(contentRoot, "entries", book.slug), { recursive: true });
    written.push(path.relative(process.cwd(), filePath).replace(/\\/g, "/"));
  }

  return new Response(JSON.stringify({ ok: true, written }), {
    headers: { "Content-Type": "application/json" },
  });
};
