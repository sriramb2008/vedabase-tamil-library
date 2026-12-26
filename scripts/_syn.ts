import { buildSyntheticEpub, TINY_PNG } from "../tests/helpers/epub";
import { parseEpub } from "../src/server/epub/parse";
const buf = buildSyntheticEpub({
  title: "சிறிய சோதனை நூல்",
  chapters: [
    { id: "chap1", href: "chap1.xhtml", body: `<div class="wrapper_content"><h1 id="c1">அத்தியாயம் ஒன்று</h1><div class="maincontainerinner"><p>முன்னுரை உரை.</p><p>பதம் 1</p><p>ஓம் நமோ பகவதே வாசுதேவாய</p><div class="text-center line-spacing">translit line</div><p>Synonyms</p><p>word meaning</p><p>Translation</p><p>translation text</p><p>Purport</p><p>purport text</p><p>பதம் 2</p><p>second text</p></div></div>` },
    { id: "chap2", href: "chap2.xhtml", body: `<div class="wrapper_content"><h1 id="c2">அத்தியாயம் இரண்டு</h1><div class="maincontainerinner"><p>chapter two text</p><p>பதம் 1</p><p>dup marker in another chapter</p></div></div>` },
  ],
});
console.log("built", buf.length);
try {
  const p = await parseEpub(buf);
  console.log("OK sections", p.sections.map(s=>s.id), "units", p.units.map(u=>`${u.id}|${u.label ?? ""}`));
  console.log("toc", JSON.stringify(p.toc.map(n=>({id:n.id,label:n.label,unit:n.unitId,sec:n.sectionId,kids:n.children.map(c=>({id:c.id,label:c.label,unit:c.unitId}))})), null, 1));
  console.log("warnings", p.warnings);
  console.log("text", JSON.stringify(p.units.map(u=>u.html.replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim())));
} catch (e) { console.log("ERR", e); }
