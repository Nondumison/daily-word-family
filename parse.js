// Reads a PDF / Word (.docx) / text file on the device (no internet needed) and turns it into
// verses, declarations, prayers and a "word" (devotional) the app can use.
(function () {
  const BOOKS = "Genesis|Gen|Exodus|Exod|Ex|Leviticus|Lev|Numbers|Num|Deuteronomy|Deut|Dt|Joshua|Josh|Judges|Judg|Ruth|Samuel|Sam|Kings|Kgs|Chronicles|Chron|Chr|Ezra|Nehemiah|Neh|Esther|Esth|Job|Psalms?|Ps|Psa|Proverbs|Prov|Pr|Ecclesiastes|Eccl|Eccles|Song of Solomon|Song of Songs|Song|Isaiah|Isa|Is|Jeremiah|Jer|Lamentations|Lam|Ezekiel|Ezek|Daniel|Dan|Hosea|Hos|Joel|Amos|Obadiah|Obad|Jonah|Micah|Mic|Nahum|Nah|Habakkuk|Hab|Zephaniah|Zeph|Haggai|Hag|Zechariah|Zech|Malachi|Mal|Matthew|Matt|Mt|Mark|Mk|Luke|Lk|John|Jn|Acts|Romans|Rom|Corinthians|Cor|Galatians|Gal|Ephesians|Eph|Philippians|Phil|Colossians|Col|Thessalonians|Thess|Timothy|Tim|Titus|Philemon|Phlm|Hebrews|Heb|James|Jas|Peter|Pet|Jude|Revelation|Rev";
  const REF_SRC = "(?:[123]\\s?)?(?:" + BOOKS + ")\\.?\\s+\\d{1,3}:\\d{1,3}(?:\\s?[-–]\\s?\\d{1,3})?(?:\\s?[,;]\\s?\\d{1,3}(?::\\d{1,3})?(?:[-–]\\d{1,3})?)*";
  const REF_RE = new RegExp(REF_SRC);
  const REF_ONLY = new RegExp("^[\\s—–-]*(" + REF_SRC + ")\\s*(?:\\(?([A-Za-z ,]{2,30})\\)?)?[\\s.]*$", "i");
  const INLINE_REF = new RegExp("\\((" + REF_SRC + ")(?:[^)]*)\\)", "g");

  const TOPIC_WORDS = {
    healing: ["heal", "health", "sick", "body", "stripes", "disease", "physician", "wellness", "immune"],
    success: ["success", "prosper", "promotion", "head and not the tail", "favour", "favor", "enlarge", "victory", "breakthrough", "open door"],
    excellence: ["excellen", "diligen", "daniel", "quality", "mediocr", "integrity", "distinguish"],
    wisdom: ["wisdom", "wise", "understanding", "discern", "knowledge", "revelation", "mind of christ", "instruction"],
    career: ["career", "work", "job", "boss", "manager", "salary", "promotion", "office", "business", "labour", "labor", "colleague", "negotiat", "position", "company"],
    exams: ["exam", "study", "studies", "course", "learn", "student", "school", "university", "concentrat"],
    marriage: ["marriage", "married", "husband", "wife", "spouse", "partner", "wedding", "relationship", "single"],
    beauty: ["beauty", "beautiful", "esther", "sarah", "grace", "elegan", "radiant", "fearfully and wonderfully", "proverbs 31", "virtuous"],
    provision: ["money", "wealth", "rich", "provision", "provide", "financ", "supply", "debt", "giver", "giving", "abundance", "prosperity"],
    peace: ["peace", "anxi", "worry", "fear", "rest", "calm", "troubled", "stress", "care upon"],
    identity: ["new creation", "child of god", "righteousness", "adopt", "sonship", "daughter", "heir", "chosen", "identity", "in christ"],
    protection: ["warfare", "enemy", "devil", "satan", "weapon", "protect", "authority", "darkness", "deliver", "armour", "armor", "refuge", "shield"],
    faith: ["faith", "believe", "confession", "confess", "impossible", "trust", "mountain"],
    presence: ["presence", "pray", "secret place", "worship", "consecrat", "holy spirit", "seek", "fellowship", "tongues"],
    joy: ["joy", "mourn", "restore", "ashes", "gladness", "rejoice", "laughter"],
    family: ["family", "nation", "children", "parents", "father and mother", "leaders", "country", "south africa", "household"]
  };

  function tagTopics(text, max) {
    const t = " " + text.toLowerCase() + " ";
    const scores = [];
    for (const [id, words] of Object.entries(TOPIC_WORDS)) {
      let s = 0;
      for (const w of words) { let i = -1; while ((i = t.indexOf(w, i + 1)) !== -1) s++; }
      if (s) scores.push([id, s]);
    }
    scores.sort((a, b) => b[1] - a[1]);
    return scores.slice(0, max || 3).map(s => s[0]);
  }

  // ---------- file readers ----------
  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".pdf")) return readPdf(file);
    if (name.endsWith(".docx")) return readDocx(file);
    if (name.endsWith(".doc")) throw new Error("Old .doc files can't be read. In Word or Pages, save it as .docx or PDF and try again.");
    return await file.text();
  }

  let pdfjs;
  async function readPdf(file) {
    if (!pdfjs) {
      pdfjs = await import("./vendor/pdf.min.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.mjs", location.href).href;
    }
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      let lastY = null, line = "";
      for (const it of tc.items) {
        if (!("str" in it)) continue;
        const y = it.transform ? it.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 3 && line) { out.push(line); line = ""; }
        line += it.str;
        if (it.hasEOL) { if (line.trim()) out.push(line); line = ""; }
        lastY = y;
      }
      if (line.trim()) out.push(line);
    }
    return out.join("\n");
  }

  // Minimal .docx (zip) reader using the browser's built-in decompression.
  async function readDocx(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("This doesn't look like a valid .docx file.");
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(off + 10, true);
      const csize = dv.getUint32(off + 20, true);
      const nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true);
      const local = dv.getUint32(off + 42, true);
      const fname = dec.decode(buf.subarray(off + 46, off + 46 + nlen));
      off += 46 + nlen + xlen + clen;
      if (fname !== "word/document.xml") continue;
      const lnlen = dv.getUint16(local + 26, true), lxlen = dv.getUint16(local + 28, true);
      const data = buf.subarray(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
      let xml;
      if (method === 0) xml = dec.decode(data);
      else {
        const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        xml = await new Response(ds).text();
      }
      xml = xml.replace(/<w:tab\/>/g, " ").replace(/<w:br[^>]*\/>/g, "\n").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
      const ta = document.createElement("textarea");
      ta.innerHTML = xml;
      return ta.value;
    }
    throw new Error("Couldn't find the text inside this Word file.");
  }

  // ---------- text → content ----------
  const NOISE = /(tik ?tok|instagram|follow me|^w ?e ?e ?k ?l ?y|^i ?n ?o ?n ?e ?a ?c ?c ?o ?r ?d|^in one accord$|^daily devotional$|^special edition$|^s p e c i a l|^ps\.? (l\.? )?sifuba\.?$|^in one$|^specialedition|^accord|^[A-Z]$|^page \d+|^\d+$|^[|\s.•-]*$)/i;

  function fixSpaced(line) {
    const toks = line.trim().split(" ");
    if (toks.length > 8 && toks.filter(t => t.length === 1).length / toks.length > 0.7) {
      if (/ {2,}/.test(line)) return line.replace(/ {2,}/g, "\u0000").replace(/ /g, "").replace(/\u0000/g, " ");
      return line.replace(/ (?=\S)/g, "").replace(/([a-z,.;!?’'])([A-Z])/g, "$1 $2").replace(/([,.;!?])(?=\S)/g, "$1 ");
    }
    return line;
  }

  function toParas(text) {
    const lines = text.replace(/\r/g, "").split("\n").map(l => fixSpaced(l.replace(/\s+/g, " ").trim()));
    const paras = [];
    let cur = "", prevLine = "";
    for (const l of lines) {
      if (l && l === prevLine) continue;
      prevLine = l;
      if (!l) { if (cur) { paras.push(cur); cur = ""; } continue; }
      if (NOISE.test(l) || (l.length < 45 && /sifuba|tik ?tok|instagram/i.test(l))) continue;
      const bullet = /^[•·\-–*]\s+/.test(l) || /^\d+[.)]\s/.test(l);
      const clean = l.replace(/^[•·*]\s+/, "");
      if (!cur) { cur = clean; continue; }
      const prevEnds = /[.!?:;"”’)]$/.test(cur);
      const nextLower = /^[a-z(]/.test(clean);
      const isHead = isHeading(clean) || isSectionTitle(clean) || REF_ONLY.test(clean) || /^["“]/.test(clean);
      if (!bullet && !isHead && !isHeading(cur) && !isSectionTitle(cur) && (nextLower || (!prevEnds && cur.length > 40))) cur += " " + clean;
      else { paras.push(cur); cur = clean; }
    }
    if (cur) paras.push(cur);
    return paras;
  }

  function isHeading(p) {
    return p.length < 60 && /^(\d+\.\s*)?(my\s+)?(daily\s+)?(p?rayer|declarations?|confessions?|scriptures?( to (meditate|stand) on.*)?|i declare:?|references?|my declarations of faith:?|as you partake.*declare:?)\s*:?$/i.test(p);
  }
  function isSectionTitle(p) {
    if (p.length > 90 || p.length < 4) return false;
    if (/^\d{1,2}\.\s+[A-Za-z]/.test(p) && !/[.!?]$/.test(p)) return true;
    const letters = p.replace(/[^A-Za-z]/g, "");
    return letters.length > 6 && letters === letters.toUpperCase() && !/^[I ]+$/.test(letters);
  }
  function cleanTitle(p) {
    let t = p.replace(/^\d{1,2}\.\s+/, "").replace(/[:\s]+$/, "").trim();
    if (t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s,(—-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(And|Of|The|In|My|To|A|For)\b/g, (w, x, i) => i ? w.toLowerCase() : w);
    return t;
  }
  function sectionOf(p) {
    const s = p.toLowerCase();
    if (/prayer/.test(s)) return "prayer";
    if (/declar|confess|i declare/.test(s)) return "decl";
    if (/scripture|reference/.test(s)) return "verse";
    return null;
  }

  const DECL_START = /^(i am|i'm|i have|i declare|i receive|i walk|i refuse|i will|i do not|i carry|i operate|i gather|i keep|i serve|i put|i trust|i give|i work|i seek|i please|i meditate|i honou?r|i abound|i scatter|i increase|i open|i reject|i break|my |no weapon|with god|jesus christ is|nothing can|greater is)/i;

  function splitInlineRefs(p) {
    const out = [];
    let last = 0, m;
    INLINE_REF.lastIndex = 0;
    while ((m = INLINE_REF.exec(p))) {
      const t = p.slice(last, m.index).trim().replace(/^[,;.!\s]+/, "");
      if (t.length > 8) out.push([t.replace(/[,;]\s*$/, "").replace(/([^.!?])$/, "$1."), m[1]]);
      last = m.index + m[0].length;
    }
    return out;
  }

  function parse(text, docName) {
    const paras = toParas(text);
    const res = { title: "", verses: [], declarations: [], prayers: [], word: null };
    const used = new Set();
    // Title
    for (let i = 0; i < Math.min(paras.length, 6); i++) {
      const p = paras[i];
      if (REF_ONLY.test(paras[i + 1] || "")) continue;
      if (p.length > 3 && p.length < 90 && !REF_RE.test(p) && !/^["“]/.test(p) && !isHeading(p) && !/^(father|lord|heavenly)/i.test(p)) {
        let t = p.includes("|") ? p.split("|").map(x => x.trim()).filter(Boolean).pop() : p; used.add(i);
        while (i + 1 < paras.length && t.length < 70 && !/[.!?]$/.test(t) && paras[i + 1].length < 45 && !/,$/.test(paras[i + 1]) && !/^(father|lord|heavenly|abba|dear)/i.test(paras[i + 1]) && !/\d{1,2}\s*\/\s*\d{1,2}/.test(paras[i + 1]) && !(t.length > 30 && t === t.toUpperCase()) && !REF_ONLY.test(paras[i + 2] || "") && !REF_RE.test(paras[i + 1]) && !/^["“]/.test(paras[i + 1]) && !isHeading(paras[i + 1])) { t += " " + paras[++i]; used.add(i); }
        const w = t.split(" ");
        if (w.length % 2 === 0 && w.slice(0, w.length / 2).join(" ") === w.slice(w.length / 2).join(" ")) t = w.slice(0, w.length / 2).join(" ");
        res.title = t.replace(/[|].*$/, "").replace(/\.$/, "").trim();
        if (res.title === res.title.toUpperCase()) res.title = cleanTitle(res.title);
        break;
      }
    }
    if (!res.title) res.title = docName.replace(/\.(pdf|docx|txt)$/i, "");

    // Pass 1: verses (quote + ref)
    const quoteRe = /^["“'‘](.{15,}?)["”'’]?[.,]?\s*(?:[—–-]+\s*(.+))?$/;
    for (let i = 0; i < paras.length; i++) {
      const p = paras[i];
      let m = p.match(/^["“](.+?)["”]\s*[.,]?\s*[—–-]+\s*(.+)$/);
      if (m && REF_RE.test(m[2])) { res.verses.push([m[2].trim(), m[1].trim()]); used.add(i); continue; }
      const ro = p.match(REF_ONLY);
      if (ro) {
        const prev = paras[i - 1], next = paras[i + 1];
        if (next && /^["“]/.test(next)) { res.verses.push([ro[1], next.replace(/^["“]|["”]$/g, "").trim()]); used.add(i); used.add(i + 1); continue; }
        if (prev && (/^["“]/.test(prev) || /["”]$/.test(prev)) && prev.length > 15 && !used.has(i - 1)) { res.verses.push([ro[1], prev.replace(/^["“]|["”]$/g, "").trim()]); used.add(i); used.add(i - 1); continue; }
        used.add(i);
      }
      m = p.match(quoteRe);
      if (m && m[2] && REF_RE.test(m[2])) { res.verses.push([m[2].match(REF_RE)[0], m[1].trim()]); used.add(i); }
    }

    // Pass 2: sections, prayers, declarations
    let section = null, prayerBuf = [], secTitle = "";
    const prayerTitles = [];
    const flushPrayer = () => {
      const t = prayerBuf.join("\n\n").trim();
      if (t.length > 40) { res.prayers.push(t); prayerTitles.push(secTitle); }
      prayerBuf = [];
    };
    for (let i = 0; i < paras.length; i++) {
      if (used.has(i)) continue;
      const p = paras[i];
      if (isHeading(p) || isSectionTitle(p)) {
        flushPrayer();
        section = sectionOf(p);
        if (isSectionTitle(p)) secTitle = cleanTitle(p);
        used.add(i); continue;
      }
      const startsPrayer = /^(father|lord|heavenly father|abba|dear (god|lord|father)|jesus|holy spirit|satan, in the name)/i.test(p) && p.length > 25;
      if (section === "prayer" || startsPrayer) {
        if (section !== "prayer") flushPrayer();
        section = "prayer"; prayerBuf.push(p); used.add(i);
        // "I declare ..." lines inside a prayer also become declarations
        p.split(/(?<=[.!])\s+/).forEach(sn => { if (/^i declare (that )?/i.test(sn) && sn.length > 25 && sn.length < 240) res.declarations.push([sn.replace(/^i declare (that )?/i, "").replace(/^./, c => c.toUpperCase()), ""]); });
        if (/amen[.!]?\s*[🙏🏾❤️\s]*$/i.test(p)) { flushPrayer(); section = null; }
        continue;
      }
      const inline = splitInlineRefs(p);
      if (inline.length >= 2 || (inline.length && (section === "decl" || DECL_START.test(p)))) { inline.forEach(d => res.declarations.push(d)); used.add(i); continue; }
      if (section === "decl" || (DECL_START.test(p) && p.length < 260)) {
        if (/^in jesus/i.test(p)) { used.add(i); continue; }
        const r = p.match(REF_RE);
        res.declarations.push([p, r ? r[0] : ""]); used.add(i); continue;
      }
    }
    flushPrayer();

    // Pass 3: devotional word from remaining paragraphs
    const rest = paras.filter((p, i) => !used.has(i) && p.length > 25 && !REF_ONLY.test(p));
    const body = rest.filter(p => p.length >= 140).slice(0, 3);
    const steps = rest.filter(p => p.length < 140 && /[.!]$/.test(p) && !/^(here are|the following)/i.test(p)).slice(0, 6);
    if (body.length && (res.verses.length || res.prayers.length)) {
      const v = res.verses[0];
      res.word = { title: res.title, ref: v ? v[0] : "", verse: v ? v[1] : "", body, steps, prayer: res.prayers[0] || "" };
    }

    // Topics
    const docTopics = tagTopics(paras.join(" "), 2);
    const withTopics = (t) => { const own = tagTopics(t, 2); const s = new Set([...own, ...docTopics]); if (!s.size) s.add("faith"); return [...s].slice(0, 3); };
    res.docTopics = docTopics;
    res.verses = res.verses.map(([ref, t]) => [ref, t, withTopics(t)]);
    res.declarations = res.declarations.map(([t, ref]) => [t, ref, withTopics(t)]);
    res.prayers = res.prayers.map((t, n) => ({ title: prayerTitles[n] || (n === 0 ? res.title : res.title + " (" + (n + 1) + ")"), text: t, topics: withTopics(t) }));
    if (res.word) res.word.topics = withTopics(res.word.body.join(" "));
    return res;
  }

  window.Importer = { readFile, parse, tagTopics };
})();
