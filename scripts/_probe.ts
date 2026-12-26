import { readFileSync, writeFileSync } from "node:fs";
import { parseEpub } from "../src/server/epub/parse";
import type { TocNode } from "../src/shared/types";
const files = [
  "staging/books/bg-book/bg-2__fd12de74c13e.epub",
  "staging/books/sb-book/sb-1__36d46b4a27f9.epub",
  "staging/books/sb-book/sb-13__92de5d8febdb.epub",
  "staging/books/small-books/sm-3__e6e593e403c8.epub",
  "staging/books/small-books/sm-7__1b376e6463b3.epub",
  "staging/books/small-books/sm-8__1387099e2cb5.epub",
  "staging/books/small-books/sm-14__73653d7d4bc3.epub",
  "staging/books/small-books/sm-18__0940a1dc94fd.epub",
  "staging/books/small-books/sm-20__a3e2860c92ad.epub",
];
let out = "";
const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&[a-z]+;|&#\d+;/g, " ").replace(/\s+/g, "");
for (const f of files) {
  const p = await parseEpub(readFileSync(f));
  const ids = new Set(p.units.map(u => u.id));
  let mapped = 0, markers = 0, maxDepth = 0; const mappedIds = new Set<string>();
  const walk = (nodes: TocNode[], d: number, prefix: string[]) => {
    for (const n of nodes) {
      maxDepth = Math.max(maxDepth, d + 1);
      if (n.unitId && ids.has(n.unitId)) { mapped++; mappedIds.add(n.unitId); }
      if (n.id.startsWith("toc-m-")) markers++;
      walk(n.children, d + 1, [...prefix, n.label]);
    }
  };
  walk(p.toc, 0, []);
  const codes: Record<string, number> = {};
  for (const w of p.warnings) codes[w.code] = (codes[w.code] ?? 0) + 1;
  const secText = p.sections.map(s => strip(s.html)).join("");
  const unitText = p.units.map(u => strip(u.html)).join("");
  out += `\n===== ${f.split("/").pop()} | sections=${p.sections.length} units=${p.units.length} tocNodes=${mapped} markers=${markers} maxDepth=${maxDepth} orphanUnits=${p.units.length - mappedIds.size} textEqual=${secText === unitText} warnings=${p.warnings.length}\n`;
  out += `warnCodes=${JSON.stringify(codes)}\n`;
  const top = p.toc.slice(0, 8).map(n => `[${n.id}] ${n.label} (children=${n.children.length}, unit=${n.unitId})`);
  out += `TOP:\n  ${top.join("\n  ")}\n`;
  // print nested structure for first node with children (up to depth 3, first 4 children)
  const fmt = (n: TocNode, d: number): string => `\n${"  ".repeat(d)}- ${n.label} {${n.id}} unit=${n.unitId} frag=${n.fragment ?? ""} sec=${n.sectionId ?? ""}` + (d < 2 ? n.children.slice(0, 4).map(c => fmt(c, d + 1)).join("") : "");
  const firstWithKids = p.toc.find(n => n.children.length > 0);
  out += `SAMPLE_NODE:${firstWithKids ? fmt(firstWithKids, 1) : "none"}\n`;
  // find a marker leaf and its unit html start
  let markerLeaf: TocNode | null = null;
  const findM = (ns: TocNode[]) => { for (const n of ns) { if (n.id.startsWith("toc-m-") && !markerLeaf) markerLeaf = n; findM(n.children); } };
  findM(p.toc);
  if (markerLeaf) {
    const leaf = markerLeaf as TocNode;
    const u = p.units.find(x => x.id === leaf.unitId);
    out += `MARKER_LEAF: label=${leaf.label} unit=${leaf.unitId} unitLabel=${u?.label} section=${u?.sectionId} htmlStart=${(u?.html ?? "").slice(0, 220).replace(/\n/g, " ")}\n`;
  }
  // last unit
  const last = p.units[p.units.length - 1];
  out += `LAST_UNIT: id=${last.id} label=${last.label ?? ""} section=${last.sectionId} sectionIds=${last.sectionIds.join("|")} htmlStart=${last.html.slice(0, 160).replace(/\n/g, " ")}\n`;
}
writeFileSync("staging/_probe.txt", out, "utf8");
console.log("written", out.length);
