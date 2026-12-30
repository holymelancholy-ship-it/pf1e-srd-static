import type { APIRoute } from "astro";
import { z } from "zod";

export const prerender = false;

const reqSchema = z.object({
  url: z.string().url(),
});

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function tableToMarkdown(rawTable: string): string {
  const rowMatches = Array.from(rawTable.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
  const grid: string[][] = [];

  rowMatches.forEach((rm, rIdx) => {
    if (!grid[rIdx]) grid[rIdx] = [];
    let cIdx = 0;
    const cells = Array.from(rm[1].matchAll(/<(th|td)([^>]*)>([\s\S]*?)<\/\1>/gi));

    for (const cm of cells) {
      while (grid[rIdx][cIdx] !== undefined) cIdx++;
      const attrs = cm[2] || "";
      const colMatch = attrs.match(/\bcolspan\s*=\s*["']?(\d+)["']?/i);
      const rowMatch = attrs.match(/\browspan\s*=\s*["']?(\d+)["']?/i);
      const colspan = Math.max(1, colMatch ? Number(colMatch[1]) : 1);
      const rowspan = Math.max(1, rowMatch ? Number(rowMatch[1]) : 1);
      const val = decodeEntities(
        cm[3].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
      )
        .replace(/\s+/g, " ")
        .replace(/\|/g, "\\|")
        .trim();

      for (let dr = 0; dr < rowspan; dr++) {
        if (!grid[rIdx + dr]) grid[rIdx + dr] = [];
        for (let dc = 0; dc < colspan; dc++) {
          if (dr === 0 && dc === 0) {
            grid[rIdx + dr][cIdx + dc] = val;
          } else if (dr > 0) {
            grid[rIdx + dr][cIdx + dc] = "^";
          } else {
            grid[rIdx + dr][cIdx + dc] = "<";
          }
        }
      }
      cIdx += colspan;
    }
  });

  if (grid.length === 0) return "";
  const width = Math.max(...grid.map((r) => r.length));
  const normalized = grid.map((r) =>
    Array.from({ length: width }, (_, i) => r[i] ?? "")
  );

  if (normalized.length >= 2 && normalized[0].includes("<")) {
    const leadSingle = normalized[0].findIndex((cell, i) => i > 0 && (cell === "<" || normalized[0][i + 1] === "<"));
    const nonEmptySecond = normalized[1].filter((v) => v !== "" && v !== "^" && v !== "<");
    if (leadSingle > 0 && nonEmptySecond.length === width - leadSingle) {
      normalized[1] = [
        ...Array.from({ length: leadSingle }, () => "^"),
        ...nonEmptySecond,
      ];
    }
  }

  const fmt = (row: string[]) => `| ${row.join(" | ")} |`;
  const sep = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
  return [fmt(normalized[0]), sep, ...normalized.slice(1).map(fmt)].join("\n");
}

function htmlToMarkdown(html: string): { title: string; body: string } {
  let cleaned = html
    .replace(/<(script|style|nav|header|footer|aside|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  const h1Match = cleaned.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = h1Match
    ? decodeEntities(h1Match[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim()
    : "";

  const rawCleaned = cleaned;
  if (h1Match && h1Match.index !== undefined) {
    const afterH1 = cleaned.slice(h1Match.index + h1Match[0].length);
    const probe = decodeEntities(
      afterH1.split("OPEN GAME LICENSE")[0].replace(/<[^>]+>/g, "")
    )
      .replace(/\s+/g, " ")
      .trim();
    if (probe.length >= 20) {
      cleaned = afterH1;
    } else {
      const mainMatch =
        rawCleaned.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ||
        rawCleaned.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
        rawCleaned.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      cleaned = (mainMatch ? mainMatch[1] : rawCleaned).replace(
        /<h1[^>]*>[\s\S]*?<\/h1>/i,
        ""
      );
    }
  }

  const savedTables: string[] = [];
  cleaned = cleaned.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => {
    const idx = savedTables.push(tableToMarkdown(tbl)) - 1;
    return `\n\n@@TABLE_${idx}@@\n\n`;
  });

  let md = cleaned
    .replace(/<h([2-4])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      return `\n\n${"#".repeat(Number(lvl))} ${inner.replace(/<[^>]+>/g, "").trim()}\n\n`;
    })
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|tr|section|article)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");

  md = decodeEntities(md);
  const oglIdx = md.indexOf("OPEN GAME LICENSE");
  if (oglIdx !== -1) {
    md = md.slice(0, oglIdx).replace(/\n[^\n]*$/, "");
  }
  md = md
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  md = md.replace(/@@TABLE_(\d+)@@/g, (_, i) => savedTables[Number(i)] ?? "");

  return { title, body: md };
}

export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }
  const parsed = reqSchema.safeParse(await request.json());
  if (!parsed.success) {
    return new Response(JSON.stringify({ ok: false, error: "Invalid URL" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const target = new URL(parsed.data.url);
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return new Response(JSON.stringify({ ok: false, error: "Only http/https allowed" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const upstream = await fetch(target.toString(), {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!upstream.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: `HTTP ${upstream.status}` }),
      { status: 502, headers: { "Content-Type": "application/json" } }
    );
  }

  const html = await upstream.text();
  let { title, body } = htmlToMarkdown(html);

  if (body.length < 20) {
    const parts = target.pathname.split("/").filter(Boolean);
    const aliasMatch = html.match(/\balias\s*=\s*["']([^"']+)["']/i);
    const alias = aliasMatch ? aliasMatch[1] : (parts[parts.length - 1] ?? "");
    const candidateApis: string[] = [];

    const scriptSrcs = Array.from(
      html.matchAll(/<script[^>]+src=["']([^"']*\/files\/js\/[^"']+)["']/gi)
    ).map((m) => m[1]);
    for (const src of scriptSrcs) {
      if (src.includes("site") || src.includes("push")) continue;
      try {
        const jsRes = await fetch(new URL(src, target.origin).toString(), {
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        if (!jsRes.ok) continue;
        const jsText = await jsRes.text();
        for (const m of jsText.matchAll(/["'](\/api\/[a-zA-Z0-9_]+)["']/g)) {
          candidateApis.push(`${target.origin}${m[1]}?alias=${encodeURIComponent(alias)}`);
        }
      } catch {
        // ignore script fetch error
      }
    }

    if (parts.length >= 2 && alias) {
      const section = parts[parts.length - 2];
      candidateApis.push(
        `${target.origin}/api/${section}Info?alias=${encodeURIComponent(alias)}`
      );
    }
    candidateApis.push(`${target.origin}/api${target.pathname.replace(/\/+$/, "")}`);

    for (const apiUrl of Array.from(new Set(candidateApis))) {
      try {
        const apiRes = await fetch(apiUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
        if (!apiRes.ok) continue;
        const payload = await apiRes.json();
        const rawText =
          typeof payload?.description === "string"
            ? payload.description
            : typeof payload?.text === "string"
              ? payload.text
              : typeof payload?.body === "string"
                ? payload.body
                : "";
        if (rawText) {
          const parsedApi = htmlToMarkdown(rawText);
          body = parsedApi.body || rawText.trim();
        }
        if (typeof payload?.name === "string" && payload.name.trim()) {
          title = payload.name.trim();
        } else if (!title && typeof payload?.title === "string") {
          title = payload.title;
        }
        if (body.length >= 20) break;
      } catch {
        // try next endpoint
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, title, body }), {
    headers: { "Content-Type": "application/json" },
  });
};
