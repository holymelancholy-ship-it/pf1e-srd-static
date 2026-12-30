import { defineConfig } from "astro/config";
import remarkSpanTables from "./src/lib/remarkSpanTables.mjs";

const site = process.env.SITE_URL || "https://github.io";
const base = process.env.BASE_PATH || "/";

export default defineConfig({
  site,
  base,
  output: "static",
  trailingSlash: "ignore",
  markdown: {
    remarkPlugins: [remarkSpanTables],
  },
});
