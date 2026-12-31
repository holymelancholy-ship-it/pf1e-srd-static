import type { APIRoute } from "astro";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const prerender = false;

const reqSchema = z.object({
  url: z.string().url(),
  book: z.string().regex(/^[a-z0-9_]+$/),
  order: z.coerce.number().int().default(0),
  subtype: z.string().default(""),
});

const RU_MAP: Record<string, string> = {
  "\u0430": "a", "\u0431": "b", "\u0432": "v", "\u0433": "g",
  "\u0434": "d", "\u0435": "e", "\u0451": "e", "\u0436": "zh",
  "\u0437": "z", "\u0438": "i", "\u0439": "y", "\u043a": "k",
  "\u043b": "l", "\u043c": "m", "\u043d": "n", "\u043e": "o",
  "\u043f": "p", "\u0440": "r", "\u0441": "s", "\u0442": "t",
  "\u0443": "u", "\u0444": "f", "\u0445": "h", "\u0446": "ts",
  "\u0447": "ch", "\u0448": "sh", "\u0449": "sch", "\u044a": "",
  "\u044b": "y", "\u044c": "", "\u044d": "e", "\u044e": "yu",
  "\u044f": "ya",
};

const ABILITY_TYPE_MAP: Record<string, "Ex" | "Sp" | "Su"> = {
  "\u044d\u043a\u0441": "Ex",
  ex: "Ex",
  "\u043f\u0441": "Sp",
  sp: "Sp",
  "\u0441\u0432": "Su",
  su: "Su",
};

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
      const val = decodeEntities(cm[3].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .replace(/\|/g, "\\|")
        .trim();
      for (let dr = 0; dr < rowspan; dr++) {
        if (!grid[rIdx + dr]) grid[rIdx + dr] = [];
        for (let dc = 0; dc < colspan; dc++) {
          grid[rIdx + dr][cIdx + dc] = dr === 0 && dc === 0 ? val : dr > 0 ? "^" : "<";
        }
      }
      cIdx += colspan;
    }
  });
  if (grid.length === 0) return "";
  const width = Math.max(...grid.map((r) => r.length));
  const norm = grid.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
  const fmt = (row: string[]) => `| ${row.join(" | ")} |`;
  const sep = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
  return [fmt(norm[0]), sep, ...norm.slice(1).map(fmt)].join("\n");
}

function cleanHtml(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const savedTables: string[] = [];
  const cleaned = raw
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<span[^>]*class=["'][^"']*\bfraction\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, "")
    .replace(/<a[^>]*class=["'][^"']*changeFraction[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/<div[^>]*class=["'][^"']*tableHeader[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => {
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
  md = decodeEntities(md)
    .split("\n")
    .map((ln) => ln.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return md.replace(/@@TABLE_(\d+)@@/g, (_, i) => savedTables[Number(i)] ?? "");
}

function toSlug(val: string): string {
  const spaced = val.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const tr = Array.from(spaced).map((ch) => (ch in RU_MAP ? RU_MAP[ch] : ch)).join("");
  return tr.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64).replace(/_+$/g, "");
}

function toNameEn(alias: string): string {
  return alias
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function parseFeatureHeader(rawHeader: string): { title: string; abilityType: "Ex" | "Sp" | "Su" | null } {
  const cleaned = cleanHtml(rawHeader).replace(/[:\s]+$/g, "").replace(/\s+/g, " ").trim();
  const dualOne = cleaned.match(/^(.+?)\s*\(\s*([^()]{2,6})\s+(?:\u0438\u043b\u0438|or)\s+([^()]{2,6})\s*\)$/i);
  if (dualOne) {
    const t1 = ABILITY_TYPE_MAP[dualOne[2].trim().toLowerCase()];
    const t2 = ABILITY_TYPE_MAP[dualOne[3].trim().toLowerCase()];
    if (t1 && t2) return { title: dualOne[1].trim(), abilityType: `${t1}/${t2}` as "Ex" };
  }
  const dual = cleaned.match(/^(.+?)\s*\(([^()]{2,6})\)\s+(?:\u0438\u043b\u0438|or)\s*\(([^()]{2,6})\)$/i);
  if (dual) {
    const t1 = ABILITY_TYPE_MAP[dual[2].trim().toLowerCase()];
    const t2 = ABILITY_TYPE_MAP[dual[3].trim().toLowerCase()];
    if (t1 && t2) return { title: dual[1].trim(), abilityType: `${t1}/${t2}` as "Ex" };
  }
  const m = cleaned.match(/^(.+?)\s*\(([^()]{2,6})\)$/);
  if (m) {
    const tag = ABILITY_TYPE_MAP[m[2].trim().toLowerCase()];
    if (tag) return { title: m[1].trim(), abilityType: tag };
  }
  return { title: cleaned, abilityType: null };
}

function splitSubfeatures(rawChunk: string): {
  mainBody: string;
  subSections: Array<{ id: string; title: string; nameEn: string; body: string; sections: never[] }>;
} {
  const md = cleanHtml(rawChunk);
  const paras = md.split(/\n\n+/).map((x) => x.trim()).filter(Boolean);
  const mainParas: string[] = [];
  const subSections: Array<{ id: string; title: string; nameEn: string; body: string; sections: never[] }> = [];

  for (const para of paras) {
    const m =
      para.match(/^\*{1,3}([^*]{2,90}?)\s*:?\*{1,3}\s*:?\s+([\s\S]+)$/) ||
      para.match(/^([^\n.:]{2,70}?\s*\((?:\u042d\u043a\u0441|\u041f\u0441|\u0421\u0432|Ex|Sp|Su)\))\s*:\s+([\s\S]+)$/i);
    if (m) {
      const parsed = parseFeatureHeader(m[1]);
      const title = parsed.abilityType
        ? `${parsed.title} (${parsed.abilityType === "Ex" ? "\u042d\u043a\u0441" : parsed.abilityType === "Sp" ? "\u041f\u0441" : "\u0421\u0432"})`
        : parsed.title;
      subSections.push({
        id: toSlug(parsed.title) || `sub_${subSections.length + 1}`,
        title,
        nameEn: "",
        body: m[2].trim(),
        sections: [],
      });
    } else if (subSections.length > 0) {
      subSections[subSections.length - 1].body += `\n\n${para}`;
    } else {
      mainParas.push(para);
    }
  }

  return { mainBody: mainParas.join("\n\n"), subSections };
}

interface AonClassItem {
  name: string;
  abilityType: "Ex" | "Sp" | "Su" | null;
}

async function fetchAonClassNames(classNameEn: string): Promise<{
  features: AonClassItem[];
  subfeatures: AonClassItem[];
}> {
  const empty = { features: [] as AonClassItem[], subfeatures: [] as AonClassItem[] };
  if (!classNameEn.trim()) return empty;
  try {
    const aonUrl =
      "https://aonprd.com" +
      "/ClassDisplay.aspx?ItemName=" +
      encodeURIComponent(classNameEn.trim());
    const res = await fetch(aonUrl, {
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return empty;
    const html = await res.text();
    const startIdx = html.indexOf("Weapon and Armor Proficiency");
    if (startIdx === -1) return empty;
    const tail = html.slice(Math.max(0, startIdx - 10));
    const endMatch = tail.match(/<h[12]\b/i);
    const block = endMatch && endMatch.index !== undefined ? tail.slice(0, endMatch.index) : tail;

    const features: AonClassItem[] = [];
    for (const m of block.matchAll(/<b[^>]*>([^<]{2,90}?)<\/b>\s*:/gi)) {
      const parsed = parseFeatureHeader(m[1]);
      if (parsed.title) features.push({ name: parsed.title, abilityType: parsed.abilityType });
    }

    const subfeatures: AonClassItem[] = [];
    for (const m of block.matchAll(/<i[^>]*>([^<]{2,90}?)<\/i>\s*:/gi)) {
      const parsed = parseFeatureHeader(m[1]);
      if (parsed.title && parsed.abilityType) {
        subfeatures.push({ name: parsed.title, abilityType: parsed.abilityType });
      }
    }

    return { features, subfeatures };
  } catch {
    return empty;
  }
}

function pickByAbilityType(
  pool: AonClassItem[],
  used: Set<number>,
  abilityType: "Ex" | "Sp" | "Su" | null
): string {
  for (let i = 0; i < pool.length; i++) {
    if (!used.has(i) && pool[i].abilityType === abilityType) {
      used.add(i);
      return pool[i].name;
    }
  }
  return "";
}

async function extractTabbedRagePowers(
  rawFeaturesHtml: string,
  parentFeatureSlug: string
): Promise<{ written: number; skippedByAbbr: Record<string, number> }> {
  const skippedByAbbr: Record<string, number> = {};
  if (!rawFeaturesHtml.includes('id="rage"') && !rawFeaturesHtml.includes("id='rage'")) {
    return { written: 0, skippedByAbbr };
  }
  const booksDir = path.resolve(process.cwd(), "src", "content", "books");
  const bookByAbbr = new Map<string, string>();
  try {
    for (const bf of await fs.readdir(booksDir)) {
      if (!bf.endsWith(".json")) continue;
      const bd = JSON.parse(await fs.readFile(path.join(booksDir, bf), "utf-8"));
      if (typeof bd?.abbr === "string" && typeof bd?.slug === "string") {
        bookByAbbr.set(bd.abbr.trim().toUpperCase(), bd.slug.trim());
      }
    }
  } catch {
    return { written: 0, skippedByAbbr };
  }

  const tabs: Array<[string, string]> = [
    ["rage", "\u0414\u0430\u0440\u044b \u044f\u0440\u043e\u0441\u0442\u0438"],
    ["totemRage", "\u0422\u043e\u0442\u0435\u043c\u043d\u044b\u0435 \u0434\u0430\u0440\u044b \u044f\u0440\u043e\u0441\u0442\u0438"],
  ];

  let written = 0;
  for (const [paneId, subtypeLabel] of tabs) {
    const pm = rawFeaturesHtml.match(
      new RegExp(`<div[^>]*id=["']${paneId}["'][^>]*>([\\s\\S]*?)<\\/div>`, "i")
    );
    if (!pm) continue;
    let idx = 1;
    for (const item of pm[1].matchAll(/<p[^>]*>\s*<dfn>([\s\S]*?)<\/dfn>([\s\S]*?)<\/p>/gi)) {
      const dfnRaw = item[1];
      const descRaw = item[2];
      const sup = dfnRaw.match(/<sup[^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>[\s\S]*?<\/sup>/i);
      const abbr = (sup ? sup[1] : "CR").trim().toUpperCase();
      const targetBook = bookByAbbr.get(abbr);
      if (!targetBook) {
        skippedByAbbr[abbr] = (skippedByAbbr[abbr] ?? 0) + 1;
        continue;
      }
      const parsedHead = parseFeatureHeader(dfnRaw.replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, ""));
      if (!parsedHead.title) continue;
      const slug = `rp_${toSlug(parsedHead.title) || `power_${idx}`}`;
      const outDir = path.resolve(process.cwd(), "src", "content", "entries", targetBook, "rage_power");
      await fs.mkdir(outDir, { recursive: true });
      const outFile = path.join(outDir, `${slug}.json`);
      let prevEn = "";
      let prevGroup = "";
      try {
        const prev = JSON.parse(await fs.readFile(outFile, "utf-8"));
        if (typeof prev?.nameEn === "string") prevEn = prev.nameEn;
        if (typeof prev?.details?.powerGroup === "string") prevGroup = prev.details.powerGroup;
      } catch {
        // new file
      }
      const details: Record<string, unknown> = { powerOrder: idx };
      if (parsedHead.abilityType) details.abilityType = parsedHead.abilityType;
      if (prevGroup) details.powerGroup = prevGroup;
      const rec = {
        slug,
        book: targetBook,
        entityType: "rage_power",
        subtype: subtypeLabel,
        title: parsedHead.title,
        nameEn: prevEn,
        parentSlug: parentFeatureSlug,
        order: idx,
        description: "",
        body: cleanHtml(descRaw),
        details,
        sections: [],
      };
      await fs.writeFile(outFile, JSON.stringify(rec, null, 2) + "\n", "utf-8");
      written++;
      idx++;
    }
  }
  return { written, skippedByAbbr };
}

function extractExClassSection(rawFeaturesHtml: string, classNameEn: string): {
  id: string;
  title: string;
  nameEn: string;
  body: string;
  sections: never[];
} | null {
  const exWord = "\u0411\u044b\u0432\u0448\u0438\u0435";
  const rx = new RegExp(
    `<(?:h[2-4]|span[^>]*textHeader[^>]*|strong|b)[^>]*>\\s*(${exWord}[^<:]{1,50})\\s*:?<\\/(?:h[2-4]|span|strong|b)>([\\s\\S]*?)(?=<p[^>]*>\\s*<dfn|<ul\\b|<div\\b|<h[1-3]\\b|<span[^>]*textHeader|$)`,
    "i"
  );
  const m = rawFeaturesHtml.match(rx);
  if (!m) return null;
  const title = cleanHtml(m[1]).replace(/[:\s]+$/g, "").trim();
  const body = cleanHtml(m[2]).trim();
  if (!title || !body) return null;
  const en = classNameEn.trim() ? `Ex-${classNameEn.trim()}s` : "Ex-Class";
  return { id: "ex_members", title, nameEn: en, body, sections: [] };
}

function normalizeHelpers(
  raw: unknown
): Array<{ name: string; isMain: boolean; alias?: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ name: string; isMain: boolean; alias?: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const name = cleanHtml(rec.name).replace(/\s+/g, " ").trim();
    if (!name) continue;
    const entry: { name: string; isMain: boolean; alias?: string } = {
      name,
      isMain: Boolean(rec.isMain),
    };
    if (typeof rec.alias === "string" && rec.alias.trim()) {
      entry.alias = rec.alias.trim();
    }
    out.push(entry);
  }
  return out;
}

export const POST: APIRoute = async ({ request }) => {
  if (!import.meta.env.DEV) {
    return new Response("Studio is available only in dev mode", { status: 403 });
  }
  const parsed = reqSchema.safeParse(await request.json());
  if (!parsed.success) {
    return new Response(JSON.stringify({ ok: false, error: parsed.error.flatten() }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const target = new URL(parsed.data.url);
  const parts = target.pathname.split("/").filter(Boolean);
  const alias = parts[parts.length - 1] ?? "";
  if (!alias) {
    return new Response(JSON.stringify({ ok: false, error: "Empty alias in URL" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const pageRes = await fetch(target.toString(), { headers: { "User-Agent": "Mozilla/5.0" } });
  const pageHtml = pageRes.ok ? await pageRes.text() : "";
  const h1Match = pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const rawH1 = h1Match ? cleanHtml(h1Match[1]).replace(/\s+/g, " ").trim() : "";
  const enMatch = rawH1.match(/\(([^)]+)\)\s*$/);
  const nameEn = enMatch ? enMatch[1].trim() : toNameEn(alias);

  const apiUrl = `${target.origin}/api/classInfo?alias=${encodeURIComponent(alias)}`;
  const apiRes = await fetch(apiUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!apiRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: `API HTTP ${apiRes.status}` }), {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
  }
  const data = await apiRes.json();
  const classSlug = toSlug(alias);
  const sourceBookAlias = typeof data?.book?.alias === "string" ? data.book.alias.trim().toLowerCase() : "";
  const titleRu =
    typeof data?.name === "string" && data.name.trim()
      ? data.name.trim()
      : rawH1.replace(/\s*\([^)]*\)\s*$/, "").trim() || nameEn;

  const contentRoot = path.resolve(process.cwd(), "src", "content", "entries", parsed.data.book);
  const classDir = path.join(contentRoot, "class");
  const featDir = path.join(contentRoot, "class_feature");
  await fs.mkdir(classDir, { recursive: true });
  await fs.mkdir(featDir, { recursive: true });

  const classFile = path.join(classDir, `${classSlug}.json`);
  let effectiveOrder = parsed.data.order;
  try {
    const prev = JSON.parse(await fs.readFile(classFile, "utf-8"));
    if (typeof prev?.order === "number" && Number.isFinite(prev.order)) effectiveOrder = prev.order;
  } catch {
    // new class file
  }

  for (const entry of await fs.readdir(featDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const candidate = path.join(featDir, entry.name);
    try {
      const existing = JSON.parse(await fs.readFile(candidate, "utf-8"));
      if (existing?.parentSlug === classSlug) await fs.unlink(candidate);
    } catch {
      // skip unreadable file
    }
  }

  const sections: Array<{ id: string; title: string; nameEn: string; body: string; sections: never[] }> = [];
  for (const [key, title, secEn] of [
    ["role", "\u0420\u043e\u043b\u044c", "Role"],
    ["tableFeatures", "\u0422\u0430\u0431\u043b\u0438\u0446\u0430 \u0440\u0430\u0437\u0432\u0438\u0442\u0438\u044f", "Class Progression"],
    ["tableSpellCount", "\u0422\u0430\u0431\u043b\u0438\u0446\u0430 \u0437\u0430\u043a\u043b\u0438\u043d\u0430\u043d\u0438\u0439", "Spells Known"],
  ]) {
    const body = cleanHtml(data[key]);
    if (body) sections.push({ id: toSlug(key), title, nameEn: secEn, body, sections: [] });
  }

  const details: Record<string, unknown> = {};
  const helpers = normalizeHelpers(data.helpers);
  if (helpers.length > 0) details.helpers = helpers;

  if (typeof data.alignment === "string" && data.alignment.trim()) details.alignment = data.alignment.trim();
  if (typeof data.hitDie === "number") details.hitDie = `d${data.hitDie}`;
  if (typeof data.startingWealth === "string" && data.startingWealth.trim()) details.startingWealth = cleanHtml(data.startingWealth);
  if (typeof data.skillRanksPerLevel === "number") details.skillRanksPerLevel = data.skillRanksPerLevel;
  if (Array.isArray(data.skills) && data.skills.length > 0) {
    details.classSkills = data.skills
      .map((s: Record<string, unknown>) => {
        const sName = typeof s?.name === "string" ? s.name.trim() : "";
        const ab = (s?.ability as Record<string, unknown> | undefined)?.shortName;
        return sName ? (typeof ab === "string" && ab ? `${sName} (${ab})` : sName) : "";
      })
      .filter(Boolean);
  }

  const exSection = extractExClassSection(
    typeof data.features === "string" ? data.features : "",
    nameEn
  );
  if (exSection) {
    sections.push(exSection);
  }

  const written: string[] = [];
  const classRecord = {
    slug: classSlug,
    book: parsed.data.book,
    entityType: "class",
    subtype: parsed.data.subtype,
    title: titleRu,
    nameEn,
    parentSlug: null,
    order: effectiveOrder,
    description: "",
    body: cleanHtml(data.fullDescription),
    details,
    sections,
  };
  await fs.writeFile(classFile, JSON.stringify(classRecord, null, 2) + "\n", "utf-8");
  written.push(path.relative(process.cwd(), classFile).replace(/\\/g, "/"));

  const rawFeaturesHtml = typeof data.features === "string" ? data.features : "";
  const featuresHtml = rawFeaturesHtml.split(/<h2\b/i)[0] ?? rawFeaturesHtml;
  const headerMatches = Array.from(
    featuresHtml.matchAll(/<span[^>]*class=["'][^"']*textHeader[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)
  );
  const aon = await fetchAonClassNames(nameEn);
  const usedAonFeat = new Set<number>();
  const usedAonSub = new Set<number>();
  const usedSlugs = new Set<string>();
  const skippedOtherBooks: string[] = [];
  let featureIdx = 1;

  for (let i = 0; i < headerMatches.length; i++) {
    const cur = headerMatches[i];
    const start = (cur.index ?? 0) + cur[0].length;
    const end = i + 1 < headerMatches.length ? (headerMatches[i + 1].index ?? featuresHtml.length) : featuresHtml.length;
    const chunkHtml = featuresHtml.slice(start, end);
    const bookLink = chunkHtml.slice(0, 320).match(/href=["']\/books\/([a-zA-Z0-9_-]+)["']/i);
    if (bookLink && sourceBookAlias && bookLink[1].toLowerCase() !== sourceBookAlias) {
      skippedOtherBooks.push(cleanHtml(cur[1]));
      continue;
    }
    const { title: fTitle, abilityType } = parseFeatureHeader(cur[1]);
    if (!fTitle) continue;
    let fSlug = `${classSlug}_${toSlug(fTitle) || `feature_${featureIdx}`}`;
    if (usedSlugs.has(fSlug)) fSlug = `${fSlug}_${featureIdx}`;
    usedSlugs.add(fSlug);
    const fDetails: Record<string, unknown> = { featureOrder: featureIdx };
    if (abilityType) fDetails.abilityType = abilityType;
    const featFile = path.join(featDir, `${fSlug}.json`);
    const hasRageTabs = chunkHtml.includes('id="rage"') || chunkHtml.includes("id='rage'");
    if (hasRageTabs) {
      await extractTabbedRagePowers(chunkHtml, fSlug);
    }
    const split = splitSubfeatures(hasRageTabs ? chunkHtml.split(/<ul\b/i)[0] : chunkHtml);
    const featNameEn = pickByAbilityType(aon.features, usedAonFeat, abilityType);
    const enrichedSections = split.subSections.map((sec) => {
      const subParsed = parseFeatureHeader(sec.title);
      const subEn = pickByAbilityType(aon.subfeatures, usedAonSub, subParsed.abilityType);
      return subEn ? { ...sec, nameEn: subEn } : sec;
    });
    const featRecord = {
      slug: fSlug,
      book: parsed.data.book,
      entityType: "class_feature",
      subtype: abilityType ?? "",
      title: fTitle,
      nameEn: featNameEn,
      parentSlug: classSlug,
      order: effectiveOrder,
      description: "",
      body: split.mainBody,
      details: fDetails,
      sections: enrichedSections,
    };
    await fs.writeFile(featFile, JSON.stringify(featRecord, null, 2) + "\n", "utf-8");
    written.push(path.relative(process.cwd(), featFile).replace(/\\/g, "/"));
    featureIdx++;
  }

  return new Response(
    JSON.stringify({ ok: true, count: written.length, skippedOtherBooks, written }),
    { headers: { "Content-Type": "application/json" } }
  );
};
