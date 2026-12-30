function textOf(node) {
  if (!node) return "";
  if (typeof node.value === "string") return node.value;
  if (Array.isArray(node.children)) return node.children.map(textOf).join("");
  return "";
}

function walk(node, fn) {
  if (!node || typeof node !== "object") return;
  fn(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) walk(child, fn);
  }
}

function makeEl(tagName, properties, children) {
  return {
    type: "element",
    tagName,
    properties: properties || {},
    children: children || [],
  };
}

export default function remarkSpanTables() {
  return (tree) => {
    walk(tree, (node) => {
      if (node.type !== "table" || !Array.isArray(node.children) || node.children.length < 2) {
        return;
      }

      const rawRows = node.children.map((row) =>
        (row.children || []).map((cell) => textOf(cell).trim())
      );

      const hasMarkers = rawRows.some((r) => r.some((v) => v === "<" || v === "^"));
      if (!hasMarkers) return;

      const width = Math.max(...rawRows.map((r) => r.length));
      const grid = rawRows.map((row) =>
        Array.from({ length: width }, (_, c) => ({
          text: row[c] ?? "",
          colspan: 1,
          rowspan: 1,
          removed: false,
        }))
      );

      // ???? ?? 2-? ?????? ????? ????? ?????/??????? ?????? ^, ? ? 1-? ?????? ???? <,
      // ???????? ??????? ?????? ??? ???????????? ????? ? ?????? ^ ? ?????? ????????.
      const firstSpanStart = grid[0].findIndex((cell) => cell.text === "<");
      if (firstSpanStart > 1 && grid.length >= 2) {
        const leadCount = firstSpanStart - 1;
        const row1Texts = grid[1].map((c) => c.text);
        const alreadyMarked = row1Texts.slice(0, leadCount).every((t) => t === "^");
        const nonEmpty = row1Texts.filter((t) => t !== "" && t !== "^" && t !== "<");
        if (!alreadyMarked && nonEmpty.length === width - leadCount) {
          grid[1] = [
            ...Array.from({ length: leadCount }, () => ({
              text: "^",
              colspan: 1,
              rowspan: 1,
              removed: false,
            })),
            ...nonEmpty.map((t) => ({
              text: t,
              colspan: 1,
              rowspan: 1,
              removed: false,
            })),
          ];
        }
      }

      for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < width; c++) {
          const cur = grid[r][c];
          if (cur.text === "<" && c > 0) {
            let left = c - 1;
            while (left > 0 && grid[r][left].removed) left--;
            if (grid[r][left] && !grid[r][left].removed) {
              grid[r][left].colspan += 1;
              cur.removed = true;
            }
          }
        }
      }

      for (let r = 1; r < grid.length; r++) {
        for (let c = 0; c < width; c++) {
          const cur = grid[r][c];
          if (!cur.removed && cur.text === "^") {
            let up = r - 1;
            while (up > 0 && grid[up][c].removed) up--;
            if (grid[up] && !grid[up][c].removed) {
              grid[up][c].rowspan += 1;
              cur.removed = true;
            }
          }
        }
      }

      const headerRowCount = Math.max(1, ...grid[0].map((c) => c.rowspan));
      const theadTrs = [];
      const tbodyTrs = [];

      for (let r = 0; r < grid.length; r++) {
        const isHeader = r < headerRowCount;
        const tag = isHeader ? "th" : "td";
        const cells = [];
        for (let c = 0; c < width; c++) {
          const item = grid[r][c];
          if (item.removed) continue;
          const props = {};
          if (item.colspan > 1) props.colspan = item.colspan;
          if (item.rowspan > 1) props.rowspan = item.rowspan;
          cells.push(makeEl(tag, props, [{ type: "text", value: item.text }]));
        }
        const tr = makeEl("tr", {}, cells);
        if (isHeader) theadTrs.push(tr);
        else tbodyTrs.push(tr);
      }

      const tableChildren = [makeEl("thead", {}, theadTrs)];
      if (tbodyTrs.length > 0) {
        tableChildren.push(makeEl("tbody", {}, tbodyTrs));
      }

      node.data = {
        hName: "table",
        hProperties: {},
        hChildren: tableChildren,
      };
    });
  };
}
