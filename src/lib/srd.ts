import { getCollection, type CollectionEntry } from "astro:content";
import { ENTITY_TYPES } from "../content.config";

export type BookData = CollectionEntry<"books">["data"];
export type RuleEntry = CollectionEntry<"rules">;
export type GameEntry = CollectionEntry<"entries">;
export type EntityType = (typeof ENTITY_TYPES)[number];

// class_feature label added
export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  class_feature: "\u041a\u043b\u0430\u0441\u0441\u043e\u0432\u044b\u0435 \u043e\u0441\u043e\u0431\u0435\u043d\u043d\u043e\u0441\u0442\u0438",
  rage_power: "\u0414\u0430\u0440\u044b \u044f\u0440\u043e\u0441\u0442\u0438",
  rogue_talent: "\u0412\u043e\u0440\u043e\u0432\u0441\u043a\u0438\u0435 \u043f\u0440\u0438\u0435\u043c\u044b",
  ranger_style: "\u0411\u043e\u0435\u0432\u044b\u0435 \u0441\u0442\u0438\u043b\u0438 \u0441\u043b\u0435\u0434\u043e\u043f\u044b\u0442\u0430",
  bloodline: "\u041d\u0430\u0441\u043b\u0435\u0434\u0438\u044f",
  skill: "\u041d\u0430\u0432\u044b\u043a\u0438",
  familiar: "\u0424\u0430\u043c\u0438\u043b\u044c\u044f\u0440\u044b",
  animal_companion: "\u0412\u0435\u0440\u043d\u044b\u0435 \u0437\u0432\u0435\u0440\u0438",
  arcane_school: "\u0428\u043a\u043e\u043b\u044b \u043c\u0430\u0433\u0438\u0438",
  school_power: "\u0421\u043f\u043e\u0441\u043e\u0431\u043d\u043e\u0441\u0442\u0438 \u0448\u043a\u043e\u043b\u044b \u043c\u0430\u0433\u0438\u0438",
  channel_energy: "\u0411\u043e\u0436\u0435\u0441\u0442\u0432\u0435\u043d\u043d\u0430\u044f \u0441\u0438\u043b\u0430",
  class: "\u041a\u043b\u0430\u0441\u0441\u044b",
  race: "\u041d\u0430\u0440\u043e\u0434\u044b",
  race_trait: "\u0428\u0442\u0440\u0438\u0445\u0438 \u043d\u0430\u0440\u043e\u0434\u0430",
  heritage: "\u041d\u0430\u0441\u043b\u0435\u0434\u0438\u044f",
  domain: "\u0421\u0444\u0435\u0440\u044b",
  subdomain: "\u041f\u043e\u0434\u0441\u0444\u0435\u0440\u044b",
  inquisition: "\u0418\u043d\u043a\u0432\u0438\u0437\u0438\u0446\u0438\u0438",
  spell: "\u0417\u0430\u043a\u043b\u0438\u043d\u0430\u043d\u0438\u044f",
  feat: "\u0427\u0435\u0440\u0442\u044b",
  creature: "\u0421\u0443\u0449\u0435\u0441\u0442\u0432\u0430",
  item: "\u041f\u0440\u0435\u0434\u043c\u0435\u0442\u044b",
};

export function withBase(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, "");
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${base}${clean}`;
}

export async function getBookMap(): Promise<Map<string, BookData>> {
  const books = await getCollection("books");
  return new Map(books.map((b) => [b.data.slug, b.data]));
}

export function buildParentTree(items: GameEntry[]): {
  roots: GameEntry[];
  childrenByParent: Map<string, GameEntry[]>;
} {
  const knownSlugs = new Set(items.map((item) => item.data.slug));
  const childrenByParent = new Map<string, GameEntry[]>();
  const roots: GameEntry[] = [];

  for (const item of items) {
    const parent = item.data.parentSlug;
    if (parent && knownSlugs.has(parent)) {
      const list = childrenByParent.get(parent) ?? [];
      list.push(item);
      childrenByParent.set(parent, list);
    } else {
      roots.push(item);
    }
  }
  return { roots, childrenByParent };
}

export const BOOK_GROUP_LABELS: Record<string, string> = {
  rulebook: "Rulebook",
  bestiary: "Bestiary",
  adventure_path: "Adventure Path",
  player_companion: "Player Companion",
  campaign_setting: "Campaign Setting",
  module: "Module",
  society: "Pathfinder Society",
  other: "Other",
};
