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
  "\u0430": "a",
  "\u0431": "b",
  "\u0432": "v",
  "\u0433": "g",
  "\u0434": "d",
  "\u0435": "e",
  "\u0451": "e",
  "\u0436": "zh",
  "\u0437": "z",
  "\u0438": "i",
  "\u0439": "y",
  "\u043a": "k",
  "\u043b": "l",
  "\u043c": "m",
  "\u043d": "n",
  "\u043e": "o",
  "\u043f": "p",
  "\u0440": "r",
  "\u0441": "s",
  "\u0442": "t",
  "\u0443": "u",
  "\u0444": "f",
  "\u0445": "h",
  "\u0446": "ts",
  "\u0447": "ch",
  "\u0448": "sh",
  "\u0449": "sch",
  "\u044a": "",
  "\u044b": "y",
  "\u044c": "",
  "\u044d": "e",
  "\u044e": "yu",
  "\u044f": "ya",
};

function cleanHtml(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  return raw
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<h([2-4])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      return `\n\n${"#".repeat(Number(lvl))} ${inner.replace(/<[^>]+>/g, "").trim()}\n\n`;
    })
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|tr|section|article)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .split("\n")
    .map((ln) => ln.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function translit(val: string): string {
  return Array.from(val.toLowerCase())
    .map((ch) => (ch in RU_MAP ? RU_MAP[ch] : ch))
    .join("");
}

function toSlug(val: string): string {
  const spaced = val.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return translit(spaced)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64)
    .replace(/_+$/g, "");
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

interface AonTrait {
  name: string;
  desc: string;
}

async function fetchAonTraits(raceNameEn: string): Promise<AonTrait[]> {
  const clean = raceNameEn.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const candidates: string[] = [clean];
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words[0].toLowerCase() !== clean.toLowerCase()) {
    candidates.push(words[0]);
  }

  const parsed: AonTrait[] = [];
  const seenNames = new Set<string>();

  for (const itemName of candidates) {
    try {
      const aonUrl =
        "https://aonprd.com" +
        "/RacesDisplay.aspx?ItemName=" +
        encodeURIComponent(itemName);
      const res = await fetch(aonUrl, {
        redirect: "follow",
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!res.ok) continue;
      const html = await res.text();
      const blocks = Array.from(
        html.matchAll(/Racial Traits\s*<\/h1>([\s\S]*?)(?=<h1\b|<h2\b|$)/gi)
      );
      for (const blkMatch of blocks) {
        const blk = blkMatch[1];
        const headers = Array.from(
          blk.matchAll(/<b[^>]*>([\s\S]{2,120}?)<\/b>\s*:/gi)
        );
        for (let i = 0; i < headers.length; i++) {
          const cur = headers[i];
          const start = (cur.index ?? 0) + cur[0].length;
          const end =
            i + 1 < headers.length ? (headers[i + 1].index ?? blk.length) : blk.length;
          const name = cleanHtml(cur[1]).replace(/\s+/g, " ").trim();
          const desc = cleanHtml(blk.slice(start, end)).replace(/\s+/g, " ").trim();
          const key = name.toLowerCase();
          if (name && !seenNames.has(key) && !/^[+\u2013-]\d/.test(name)) {
            seenNames.add(key);
            parsed.push({ name, desc });
          }
        }
      }
    } catch {
      continue;
    }
  }
  return parsed;
}

function traitTokens(text: string): Set<string> {
  const low = text.toLowerCase();
  const tokens = new Set<string>();
  for (const num of low.matchAll(/[+-]?\d+/g)) {
    tokens.add("n:" + num[0].replace(/^\+/, ""));
  }
  const rules: Array<[RegExp, string]> = [
    [/darkvision|\u043d\u043e\u0447\u043d\u043e\u0435 \u0437\u0440\u0435\u043d\u0438\u0435/, "k:darkvision"],
    [/low-light|\u0441\u0443\u043c\u0435\u0440\u0435\u0447\u043d/, "k:lowlight"],
    [/light blind|\u0441\u0432\u0435\u0442\u043e\u0432\u0430\u044f \u0441\u043b\u0435\u043f\u043e\u0442/, "k:lightblind"],
    [/light sensitiv|\u0441\u0432\u0435\u0442\u043e\u0447\u0443\u0432\u0441\u0442\u0432/, "k:lightsens"],
    [/spell resistance|\u0443\u0441\u0442\u043e\u0439\u0447\u0438\u0432\u043e\u0441\u0442\u044c \u043a \u043c\u0430\u0433/, "k:sr"],
    [/spell-like|\u043f\u0441\u0435\u0432\u0434\u043e\u0437\u0430\u043a\u043b\u0438\u043d/, "k:sla"],
    [/poison|\u044f\u0434/, "k:poison"],
    [/weapon|\u043e\u0440\u0443\u0436\u0438/, "k:weapon"],
    [/language|\u044f\u0437\u044b\u043a/, "k:lang"],
    [/small creature|\u043d\u0435\u0431\u043e\u043b\u044c\u0448\u043e\u0439 \u0440\u0430\u0437\u043c\u0435\u0440/, "k:small"],
    [/medium creature|\u0441\u0440\u0435\u0434\u043d\u0438\u0439 \u0440\u0430\u0437\u043c\u0435\u0440/, "k:medium"],
    [/armor or encumbrance|\u0431\u0440\u043e\u043d\u0435\u0439|\u043c\u0435\u0434\u043b\u0435\u043d\u043d\u043e, \u043d\u043e \u0432\u0435\u0440\u043d\u043e/, "k:slowsteady"],
    [/base speed|\u0431\u0430\u0437\u043e\u0432\u0430\u044f \u0441\u043a\u043e\u0440\u043e\u0441\u0442\u044c/, "k:speed"],
    [/perception|\u0432\u043d\u0438\u043c\u0430\u043d\u0438/, "k:perception"],
    [/immunit|\u043d\u0435\u0432\u043e\u0441\u043f\u0440\u0438\u0438\u043c\u0447|\u0438\u043c\u043c\u0443\u043d\u0438\u0442/, "k:immune"],
    [/bull rush|trip|\u0442\u0430\u0440\u0430\u043d|\u043f\u043e\u0434\u0441\u0435\u0447\u043a/, "k:stability"],
    [/subtype|\u043f\u043e\u0434\u0442\u0438\u043f/, "k:subtype"],
    [/saving throw|\u0441\u043f\u0430\u0441\u0431\u0440\u043e\u0441/, "k:saves"],
    [/dodge bonus|\u0443\u043a\u043b\u043e\u043d\u0435\u043d/, "k:dodge"],
    [/stonework|stonecunning|\u043a\u0430\u043c\u0435\u043d|\u043a\u0430\u043c\u043d/, "k:stone"],
    [/stealth|\u0441\u043a\u0440\u044b\u0442\u043d\u043e\u0441\u0442/, "k:stealth"],
    [/craft|\u0440\u0435\u043c\u0435\u0441\u043b/, "k:craft"],
    [/hatred|goblinoid|reptilian|\u043d\u0435\u043d\u0430\u0432\u0438\u0441\u0442|\u0433\u043e\u0431\u043b\u0438\u043d|\u0440\u0435\u043f\u0442\u0438\u043b/, "k:hatred"],
    [/luck bonus|\bfortunate\b|\u0443\u0434\u0430\u0447/, "k:luck"],
    [/\bsenses\b|\u0432\u043e\u0441\u043f\u0440\u0438\u044f\u0442/, "k:senses"],
    [/\bsorcery\b|\bfiendish\b|\u0431\u0435\u0441\u0442\u0438/, "k:fiend"],
    [/outsider|\btype\b|\u043f\u043e\u0442\u0443\u0441\u0442\u043e\u0440\u043e\u043d|\b\u0442\u0438\u043f\b/, "k:type"],
    [/\bcold\b|\belectricity\b|\bfire\b|\u0445\u043e\u043b\u043e\u0434|\u044d\u043b\u0435\u043a\u0442\u0440\u0438\u0447|\u043e\u0433\u043d|\u043e\u0433\u043e\u043d/, "k:elem_resist"],
  ];
  for (const [rx, tag] of rules) {
    if (rx.test(low)) tokens.add(tag);
  }
  return tokens;
}

function pickBestAonName(
  titleRu: string,
  descRu: string,
  pool: AonTrait[],
  used: Set<number>
): string {
  const src = traitTokens(`${titleRu} ${descRu}`);
  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < pool.length; i++) {
    if (used.has(i)) continue;
    const dst = traitTokens(`${pool[i].name} ${pool[i].desc}`);
    let score = 0;
    for (const tok of src) {
      if (dst.has(tok)) {
        score += tok.startsWith("k:") ? 3 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestIdx !== -1 && bestScore >= 2) {
    used.add(bestIdx);
    return pool[bestIdx].name;
  }
  return "";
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
  const titleRu = rawH1.replace(/\s*\([^)]*\)\s*$/, "").trim() || toNameEn(alias);
  const enMatch = rawH1.match(/\(([^)]+)\)\s*$/);
  const nameEn = enMatch ? enMatch[1].trim() : toNameEn(alias);

  const apiUrl = `${target.origin}/api/raceInfo?alias=${encodeURIComponent(alias)}`;
  const apiRes = await fetch(apiUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!apiRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: `API HTTP ${apiRes.status}` }), {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
  }
  const data = await apiRes.json();
  const raceSlug = toSlug(alias);

  const sectionDefs: Array<[string, string, string]> = [
    ["physicalDescription", "\u0412\u043d\u0435\u0448\u043d\u043e\u0441\u0442\u044c", "Physical Description"],
    ["society", "\u041e\u0431\u0449\u0435\u0441\u0442\u0432\u043e", "Society"],
    ["relations", "\u041e\u0442\u043d\u043e\u0448\u0435\u043d\u0438\u044f", "Relations"],
    ["alignmentAndReligion", "\u041c\u0438\u0440\u043e\u0432\u043e\u0437\u0437\u0440\u0435\u043d\u0438\u0435 \u0438 \u0440\u0435\u043b\u0438\u0433\u0438\u044f", "Alignment and Religion"],
    ["adventurers", "\u041f\u0440\u0438\u043a\u043b\u044e\u0447\u0435\u043d\u0438\u044f", "Adventurers"],
    ["namesDescription", "\u0418\u043c\u0435\u043d\u0430", "Names"],
    ["additionalDescription", "\u0414\u043e\u043f\u043e\u043b\u043d\u0438\u0442\u0435\u043b\u044c\u043d\u043e", "Additional Description"],
  ];

  const sections = sectionDefs
    .map(([key, title, secEn]) => ({
      id: toSlug(key),
      title,
      nameEn: secEn,
      body: cleanHtml(data[key]),
      sections: [],
    }))
    .filter((s) => s.body.length > 0);

  const details: Record<string, unknown> = {};
  const helpers = normalizeHelpers(data.helpers);
  if (helpers.length > 0) details.helpers = helpers;

  if (Array.isArray(data.names)) {
    const maleNames: string[] = [];
    const femaleNames: string[] = [];
    for (const item of data.names) {
      if (!item || typeof item !== "object") continue;
      const n = cleanHtml((item as Record<string, unknown>).name);
      if (!n) continue;
      if ((item as Record<string, unknown>).isMale) maleNames.push(n);
      else femaleNames.push(n);
    }
    if (maleNames.length > 0) details.maleNames = maleNames;
    if (femaleNames.length > 0) details.femaleNames = femaleNames;
  }

  const contentRoot = path.resolve(process.cwd(), "src", "content", "entries", parsed.data.book);
  const raceDir = path.join(contentRoot, "race");
  const traitDir = path.join(contentRoot, "race_trait");
  await fs.mkdir(raceDir, { recursive: true });
  await fs.mkdir(traitDir, { recursive: true });

  for (const entry of await fs.readdir(traitDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const candidate = path.join(traitDir, entry.name);
    try {
      const existing = JSON.parse(await fs.readFile(candidate, "utf-8"));
      if (existing?.parentSlug === raceSlug) {
        await fs.unlink(candidate);
      }
    } catch {
      // skip unreadable file
    }
  }

  const written: string[] = [];
  const raceFile = path.join(raceDir, `${raceSlug}.json`);
  const raceRecord = {
    slug: raceSlug,
    book: parsed.data.book,
    entityType: "race",
    subtype: parsed.data.subtype,
    title: titleRu,
    nameEn,
    parentSlug: null,
    order: parsed.data.order,
    description: "",
    body: cleanHtml(data.description),
    details,
    sections,
  };
  await fs.writeFile(raceFile, JSON.stringify(raceRecord, null, 2) + "\n", "utf-8");
  written.push(path.relative(process.cwd(), raceFile).replace(/\\/g, "/"));

  const rawTraits = Array.isArray(data.baseRaceTraits) ? data.baseRaceTraits : [];
  const baseTraits = rawTraits.filter((trait) => {
    if (!trait || typeof trait !== "object") return false;
    const t = trait as Record<string, unknown>;
    const hasTitle = cleanHtml(t.name ?? t.title ?? "").trim().length > 0;
    const hasBody = cleanHtml(t.description ?? t.text ?? "").trim().length > 0;
    return hasTitle && hasBody;
  });
  const aonNames = await fetchAonTraits(nameEn);
  const usedAon = new Set<number>();
  const usedSlugs = new Set<string>();
  let idx = 1;
  for (const trait of baseTraits) {
    const t = trait as Record<string, unknown>;
    const tTitle = cleanHtml(t.name ?? t.title ?? "").replace(/\s+/g, " ").trim();
    const tDesc = cleanHtml(t.description ?? t.text ?? "").replace(/\s+/g, " ").trim();
    const rawEn = typeof t.engName === "string" ? t.engName.trim() : "";
    const isAbilityMod = /^[+\u2013-]\d/.test(tTitle);
    const tEn = rawEn || (isAbilityMod ? "Ability Score Modifiers" : pickBestAonName(tTitle, tDesc, aonNames, usedAon));
    const rawKey = isAbilityMod
      ? "ability_score_modifiers"
      : toSlug(String(t.alias || tEn || tTitle)) || `trait_${idx}`;
    let traitSlug = `${raceSlug}_${rawKey}`;
    if (usedSlugs.has(traitSlug)) {
      traitSlug = `${traitSlug}_${idx}`;
    }
    usedSlugs.add(traitSlug);

    const subItems = Array.isArray(t.baseRaceTraits) ? t.baseRaceTraits : [];
    const subSections = subItems
      .filter((sub): sub is Record<string, unknown> => Boolean(sub && typeof sub === "object"))
      .map((sub, sIdx) => {
        const sTitle = cleanHtml(sub.name ?? sub.title ?? "").replace(/\s+/g, " ").trim();
        return {
          id: toSlug(sTitle) || `sub_${sIdx + 1}`,
          title: sTitle || `Subtrait ${sIdx + 1}`,
          nameEn: typeof sub.engName === "string" ? sub.engName.trim() : "",
          body: cleanHtml(sub.description ?? sub.text ?? ""),
          sections: [],
        };
      });

    const traitRecord = {
      slug: traitSlug,
      book: parsed.data.book,
      entityType: "race_trait",
      subtype: "base",
      title: tTitle || tEn || traitSlug,
      nameEn: tEn,
      parentSlug: raceSlug,
      order: parsed.data.order,
      description: "",
      body: cleanHtml(t.description ?? t.text ?? ""),
      details: {},
      sections: subSections,
    };
    const traitFile = path.join(traitDir, `${traitSlug}.json`);
    await fs.writeFile(traitFile, JSON.stringify(traitRecord, null, 2) + "\n", "utf-8");
    written.push(path.relative(process.cwd(), traitFile).replace(/\\/g, "/"));
    idx++;
  }

  return new Response(JSON.stringify({ ok: true, count: written.length, aonCount: aonNames.length, written }), {
    headers: { "Content-Type": "application/json" },
  });
};
