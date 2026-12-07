window.APP_VERSION = "1.7.0";
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const view = $("#view");
  const LIB = window.LIB;
  const TOPICS = LIB.topics;
  const topicName = id => (TOPICS.find(t => t.id === id) || {}).name || id;
  const topicIcon = id => (TOPICS.find(t => t.id === id) || {}).icon || "•";

  // ---------- edition ----------
  // edition.js says which copy this is (yours or the family copy). Each copy keeps its own data.
  const ED = Object.assign({ id: "main", prefix: "dw.", defaultName: "", welcome: false }, self.EDITION || {});
  const P = ED.prefix;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let installEvt = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; if (location.hash === "#more") route(); });

  // ---------- storage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); return true; } catch (e) { toast("Your phone's storage is full — couldn't save."); return false; } }
  };
  const settings = Object.assign({ fs: 1, time: "06:00", name: ED.defaultName, bible: "nkjv", theme: "plum", mode: "auto", useMine: true, prefer: "TPT", bver: "bsb" }, store.get("settings", {}));
  const saveSettings = () => store.set("settings", settings);
  // Bible version: built-in verses can show NKJV or KJV; imported verses keep their own wording.
  // Your own pasted wording (e.g. TPT, AMP) for a verse, keyed by reference: { "Isaiah 26:3": { TPT: "...", AMP: "..." } }
  const MY_VERSIONS = ["TPT", "AMP", "AMPC", "NIV", "NLT", "ESV", "MSG", "Other"];
  const myVerses = () => store.get("myverses", {});
  function mine(ref) {
    if (!settings.useMine) return null;
    const m = myVerses()[ref]; if (!m) return null;
    const ver = m[settings.prefer] ? settings.prefer : Object.keys(m)[0];
    return ver ? { ver, text: m[ver] } : null;
  }
  const vText = v => { const m = mine(v.ref); if (m) return m.text; if (v.ver) return v.text; return (!v.src && settings.bible === "nkjv" && window.NKJV && window.NKJV[v.ref]) ? window.NKJV[v.ref] : v.text; };
  const vLabel = v => { const m = mine(v.ref); if (m) return " · " + m.ver; if (v.ver) return " · " + v.ver; return v.src ? "" : (settings.bible === "nkjv" ? " · NKJV" : " · KJV"); };
  document.documentElement.style.setProperty("--fs", settings.fs);

  // ---------- dates ----------
  const pad = n => String(n).padStart(2, "0");
  const keyOf = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const todayKey = () => keyOf(new Date());
  const dayNum = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };

  // ---------- library ----------
  let ALL = [];
  function buildLibrary() {
    const items = [];
    LIB.verses.forEach(([ref, text, topics], i) => items.push({ id: "v" + i, kind: "verse", ref, text, topics }));
    LIB.declarations.forEach(([text, ref, topics], i) => items.push({ id: "d" + i, kind: "decl", ref, text, topics }));
    LIB.prayers.forEach((p, i) => items.push({ id: "p" + i, kind: "prayer", title: p.title, text: p.text, topics: p.topics, src: p.src }));
    LIB.words.forEach((w, i) => {
      items.push({ id: "w" + i, kind: "word", title: w.title, ref: w.ref, verse: w.verse, body: w.body, steps: w.steps, prayer: w.prayer, topics: w.topics, src: w.src });
      items.push({ id: "wp" + i, kind: "prayer", title: w.title, text: w.prayer, topics: w.topics, src: w.src });
    });
    for (const doc of store.get("imports", [])) {
      const src = "Added: " + doc.name;
      doc.verses.forEach(([ref, text, topics], i) => items.push({ id: doc.id + "v" + i, kind: "verse", ref, text, topics, src, imp: doc.id }));
      doc.declarations.forEach(([text, ref, topics], i) => items.push({ id: doc.id + "d" + i, kind: "decl", ref, text, topics, src, imp: doc.id }));
      doc.prayers.forEach((p, i) => items.push({ id: doc.id + "p" + i, kind: "prayer", title: p.title, text: p.text, topics: p.topics, src, imp: doc.id }));
      if (doc.word) items.push(Object.assign({ id: doc.id + "w", kind: "word", src, imp: doc.id }, doc.word));
    }
    // verses saved from the Bible reader
    Object.entries(store.get("bverses", {})).forEach(([id, x]) => items.push({ id, kind: "verse", ref: x.ref, text: x.text, ver: x.ver, topics: [], bib: true }));
    ALL = items;
  }
  const byId = id => ALL.find(x => x.id === id);
  const ofKind = (k, topic) => ALL.filter(x => x.kind === k && !x.bib && (!topic || (x.topics || []).includes(topic)));

  // ---------- daily selection ----------
  function rng(seedStr) {
    let h = 1779033703 ^ seedStr.length;
    for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }
  function defaultFocus() { return TOPICS[dayNum() % TOPICS.length].id; }
  function focusToday() { const f = store.get("focus", null); return f && f.date === todayKey() ? f.topic : defaultFocus(); }

  function pick(pool, n, r, seen, today, recent) {
    const fresh = pool.filter(x => x.imp && (!seen[x.id] || seen[x.id] === today));
    const others = pool.filter(x => !fresh.includes(x));
    const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    // avoid repeating what was shown in the last few days when possible
    const notRecent = shuffle(others.filter(x => !recent.has(x.id)));
    const wasRecent = shuffle(others.filter(x => recent.has(x.id)));
    return [...fresh, ...notRecent, ...wasRecent].slice(0, n);
  }

  function todaysPicks(force) {
    const date = todayKey(), focus = focusToday();
    const cached = store.get("today", null);
    if (!force && cached && cached.date === date && cached.focus === focus && cached.v && byId(cached.v)) return cached;
    const r = rng(date + "|" + focus);
    const seen = store.get("seen", {});
    const history = store.get("history", []); // [{date, ids}]
    const recent = new Set(history.filter(h => h.date !== date).slice(-7).flatMap(h => h.ids));
    const pool = (k) => { const p = ofKind(k, focus); return p.length ? p : ofKind(k); };
    const v = pick(pool("verse"), 1, r, seen, date, recent)[0];
    let d = pick(pool("decl"), 5, r, seen, date, recent);
    if (d.length < 5) d = d.concat(pick(ofKind("decl").filter(x => !d.includes(x)), 5 - d.length, r, seen, date, recent));
    const p = pick(pool("prayer"), 1, r, seen, date, recent)[0];
    const w = pick(pool("word"), 1, r, seen, date, recent)[0];
    const picks = { date, focus, v: v && v.id, d: d.map(x => x.id), p: p && p.id, w: w && w.id };
    const ids = [picks.v, ...picks.d, picks.p, picks.w].filter(Boolean);
    ids.forEach(id => { if (!seen[id]) seen[id] = date; });
    store.set("seen", seen);
    const h = history.filter(x => x.date !== date); h.push({ date, ids }); store.set("history", h.slice(-14));
    store.set("today", picks);
    return picks;
  }

  // ---------- helpers ----------
  const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let toastT;
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
  function openSheet(html) { $("#sheet-body").innerHTML = html; $("#sheet").hidden = false; }
  function closeSheet() { $("#sheet").hidden = true; $("#sheet-body").innerHTML = ""; }
  $("#sheet").addEventListener("click", e => { if (e.target.hasAttribute("data-close")) closeSheet(); });

  // ---------- icons (inline SVG, 1.75 stroke) ----------
  const svg = (d, fill) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="${fill ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const IC = {
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    share: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
    speaker: '<path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
  };
  const icon = (n, fill) => svg(IC[n], fill);

  const saved = () => store.get("saved", []);
  const isSaved = id => saved().includes(id);
  function toggleSave(id, btn) {
    let s = saved();
    if (s.includes(id)) s = s.filter(x => x !== id); else s.unshift(id);
    store.set("saved", s);
    if (id.startsWith("b:") && !s.includes(id) && btn) { const bv = store.get("bverses", {}); delete bv[id]; store.set("bverses", bv); }
    if (btn) { btn.classList.toggle("on", s.includes(id)); btn.innerHTML = icon("heart", s.includes(id)); }
    toast(s.includes(id) ? "Saved" : "Removed from saved");
  }
  const heart = id => `<button class="icon-btn ${isSaved(id) ? "on" : ""}" data-save="${esc(id)}" aria-label="Save">${icon("heart", isSaved(id))}</button>`;
  const shareBtn = id => `<button class="icon-btn" data-share="${esc(id)}" aria-label="Share">${icon("share")}</button>`;

  function plainText(it) {
    if (it.kind === "verse") return `"${vText(it)}" — ${it.ref}${vLabel(it).replace(" · ", " ")}`;
    if (it.kind === "decl") return it.text + (it.ref ? ` (${it.ref})` : "");
    if (it.kind === "prayer") return it.title + "\n\n" + it.text;
    if (it.kind === "word") return `${it.title}\n\n"${it.verse}" — ${it.ref}\n\n${(it.body || []).join("\n\n")}`;
    return it.text || "";
  }
  async function share(id) {
    const it = byId(id); if (!it) return;
    const text = plainText(it);
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast("Copied"); }
    } catch (e) { /* cancelled */ }
  }

  let speaking = null;
  function speak(text, btn) {
    const ss = window.speechSynthesis;
    if (!ss) { toast("Read-aloud isn't available on this device."); return; }
    if (speaking) { ss.cancel(); speaking.innerHTML = icon("speaker") + "<span>Listen</span>"; const same = speaking === btn; speaking = null; if (same) return; }
    const u = new SpeechSynthesisUtterance(text);
    const voices = ss.getVoices();
    u.voice = voices.find(v => /en-ZA/i.test(v.lang)) || voices.find(v => /en-GB/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang)) || null;
    u.rate = 0.92;
    u.onend = () => { if (speaking) speaking.innerHTML = icon("speaker") + "<span>Listen</span>"; speaking = null; };
    speaking = btn; btn.innerHTML = icon("stop") + "<span>Stop</span>";
    ss.speak(u);
  }

  // ---------- prayed / streak ----------
  const prayed = () => store.get("prayed", {});
  function streak() {
    const p = prayed(); let n = 0; const d = new Date();
    if (!p[keyOf(d)]) d.setDate(d.getDate() - 1);
    while (p[keyOf(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ---------- views ----------
  function greeting() { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }

  function setPrayed(on) {
    const pr = prayed(), k = todayKey();
    if (on) pr[k] = true; else delete pr[k];
    store.set("prayed", pr);
  }

  function streakInfo() {
    const n = streak(), done = !!prayed()[todayKey()];
    openSheet(`<h3>Your prayer streak</h3>
      <p>Each day you finish your time with God, tap <b>Amen</b> at the bottom of the Today page. That marks the day as prayed.</p>
      <p>Every day in a row adds one to your streak. If a day is missed, the streak starts again from the next Amen.</p>
      <p class="note">${done ? "Today is marked as prayed." : "Today isn't marked yet."} Current streak: ${plural(n, "day")}.</p>
      <button class="btn ghost block" data-close>Close</button>`);
  }

  function renderToday() {
    const t = todaysPicks();
    const focus = t.focus;
    const v = byId(t.v), p = byId(t.p), w = byId(t.w);
    const decls = t.d.map(byId).filter(Boolean);
    const done = !!prayed()[todayKey()];
    const n = streak();
    const dateStr = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    view.innerHTML = `
      <header class="page-head">
        <p class="eyebrow">${esc(dateStr)}</p>
        <h1>${greeting()}${settings.name ? ", " + esc(settings.name) : ""}</h1>
        <div class="head-meta">
          <button class="pill ${done ? "done" : ""}" id="streakBtn">${done ? icon("check") : ""}${n ? plural(n, "day") + " streak" : "Start your streak"}</button>
          <span class="dot">·</span>
          <span>Focus: <button class="link" id="focusBtn">${esc(topicName(focus))}</button></span>
        </div>
      </header>

      ${testimonyHighlight()}

      ${v ? `<section class="block hero">
        <div class="block-head"><h2>Verse for today</h2>${wordingBtn(v)}${shareBtn(v.id)}${heart(v.id)}</div>
        <p class="verse">${esc(vText(v))}</p>
        <p class="ref">${esc(v.ref)}${vLabel(v)}${ctxLink(v.ref)}</p>
      </section>` : ""}

      <section class="block">
        <div class="block-head"><h2>Declarations</h2><button class="text-btn" id="speakDecl">${icon("speaker")}<span>Listen</span></button></div>
        <p class="hint">Speak these out loud over your day.</p>
        <ul class="decl">${decls.map(d => `<li><p>${esc(d.text)}</p>${d.ref ? `<span class="ref-sm">${esc(d.ref)}</span>` : ""}</li>`).join("")}</ul>
      </section>

      ${p ? `<section class="block">
        <div class="block-head"><h2>Prayer</h2>${shareBtn(p.id)}${heart(p.id)}</div>
        <h3>${esc(p.title)}</h3>
        <div class="prayer dropcap clamp" id="prayerText">${esc(p.text)}</div>
        <button class="more-link" data-expand="prayerText">Read the full prayer</button>
        ${p.src ? `<p class="src">${esc(p.src)}</p>` : ""}
      </section>` : ""}

      ${w ? wordCard(w, true) : ""}

      <section class="amen ${done ? "done" : ""}">
        ${done
          ? `<p class="amen-title">${icon("check")} You've prayed today</p><p class="hint">${plural(n, "day")} in a row. See you tomorrow.</p><button class="text-btn quiet" id="undoAmen">Undo</button>`
          : `<p class="hint">Finished your time with God?</p><button class="btn block" id="amenBtn">Amen, I've prayed today</button><p class="hint small">This marks today and grows your streak.</p>`}
      </section>
    `;
    $("#streakBtn").onclick = streakInfo;
    const amen = $("#amenBtn");
    if (amen) amen.onclick = () => { setPrayed(true); toast(streak() > 1 ? "Amen. " + plural(streak(), "day") + " in a row." : "Amen. Your streak has started."); renderToday(); };
    const undo = $("#undoAmen");
    if (undo) undo.onclick = () => { setPrayed(false); renderToday(); };
    $("#focusBtn").onclick = () => {
      openSheet(`<h3>Today's focus</h3><p class="note">Your verse, declarations and prayer will come from this topic.</p>
        <div class="choice-list">${TOPICS.map(x => `<button class="${x.id === focus ? "on" : ""}" data-focus="${x.id}"><span>${esc(x.name)}</span>${x.id === focus ? icon("check") : ""}</button>`).join("")}</div>`);
    };
    const sd = $("#speakDecl");
    sd.onclick = () => speak(decls.map(d => d.text).join(". "), sd);
    fixClamps();
  }

  function wordCard(w, collapsed) {
    const id = "word_" + w.id;
    return `<section class="block">
      <div class="block-head"><h2>${collapsed ? "Word for today" : "Devotional"}</h2>${shareBtn(w.id)}${heart(w.id)}</div>
      <h3>${esc(w.title)}</h3>
      ${w.verse ? `<blockquote class="quote"><p>${esc(w.verse)}</p><cite>${esc(w.ref)}</cite></blockquote>` : ""}
      <div class="${collapsed ? "clamp" : ""}" id="${id}">
        ${(w.body || []).map(b => `<p>${esc(b)}</p>`).join("")}
        ${w.steps && w.steps.length ? `<h4>Live it out</h4><ul class="steps">${w.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
        ${w.prayer && !collapsed ? `<h4>Prayer</h4><p class="prayer">${esc(w.prayer)}</p>` : ""}
      </div>
      ${collapsed ? `<button class="more-link" data-expand="${id}">Read more</button>` : ""}
      ${w.src ? `<p class="src">${esc(w.src)}</p>` : ""}
    </section>`;
  }

  function fixClamps() {
    view.querySelectorAll(".clamp").forEach(el => {
      if (el.scrollHeight <= el.clientHeight + 4) {
        el.classList.remove("clamp");
        const b = view.querySelector(`[data-expand="${el.id}"]`); if (b) b.remove();
      }
    });
  }

  // ---------- testimonies ----------
  const TTYPES = { testimony: "Testimony", miracle: "Miracle", answered: "Answered prayer", thanks: "Thanksgiving" };
  const testimonies = () => store.get("testimonies", []).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.created - a.created);
  const fmtDate = k => { if (!k) return ""; const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }); };
  const thankBtn = t => `<button class="text-btn" data-thank="${esc(t.id)}">Thank You, Lord${t.thanks ? `<span class="count">${t.thanks}</span>` : ""}</button>`;

  function testimonyHighlight() {
    const ts = testimonies();
    if (!ts.length) return `<a class="band nudge" href="#testimonies"><span>What has God done for you lately?</span><b>Write a testimony ${icon("chev")}</b></a>`;
    const today = todayKey(), md = today.slice(5), yr = today.slice(0, 4);
    let t = ts.find(x => x.date && x.date.slice(5) === md && x.date.slice(0, 4) !== yr);
    let label = t ? "On this day in " + t.date.slice(0, 4) : "Remember what God did";
    if (!t) { const r = rng(today + "|testimony"); t = ts[Math.floor(r() * ts.length)]; }
    return `<section class="band remember">
      <div class="block-head"><h2>${esc(label)}</h2><a class="text-btn quiet" href="#testimonies">All</a></div>
      <h3>${esc(t.title || TTYPES[t.type] || "Testimony")}</h3>
      <p class="excerpt">${esc(t.text)}</p>
      <div class="foot"><span class="src">${esc(fmtDate(t.date))}</span>${thankBtn(t)}</div>
    </section>`;
  }

  const notesTabs = on => `<div class="seg">${[["testimonies", "Testimonies"], ["journal", "Journal"]].map(([k, l]) => `<a href="#${k}" class="${k === on ? "on" : ""}">${l}</a>`).join("")}</div>`;

  function renderTestimonies() {
    const ts = testimonies();
    const thanks = ts.reduce((a, t) => a + (t.thanks || 0), 0);
    view.innerHTML = `<header class="page-head"><h1>Testimonies</h1><p class="lead">Write down what God has done, and thank Him for it.</p></header>
      ${notesTabs("testimonies")}
      <button class="btn block" data-new-t>Write a testimony</button>
      ${ts.length ? `<p class="hint center" style="margin-top:14px">${ts.length === 1 ? "1 testimony" : ts.length + " testimonies"}${thanks ? " · thanked God " + plural(thanks, "time") : ""}</p>` : ""}
      ${ts.length ? ts.map(t => `<section class="block entry">
          <div class="block-head"><h2>${esc(TTYPES[t.type] || TTYPES.testimony)}</h2><button class="icon-btn" data-edit-t="${esc(t.id)}" aria-label="Edit">${icon("edit")}</button></div>
          ${t.title ? `<h3>${esc(t.title)}</h3>` : ""}
          <div class="prayer clamp" id="t_${esc(t.id)}">${esc(t.text)}</div>
          <button class="more-link" data-expand="t_${esc(t.id)}">Read more</button>
          <div class="foot"><span class="src">${esc(fmtDate(t.date))}</span>${thankBtn(t)}</div>
        </section>`).join("")
        : `<div class="empty"><p>No testimonies yet.</p><p class="hint">Start with something small. Every answered prayer counts.</p></div>`}`;
    fixClamps();
  }

  function editTestimony(id) {
    const t = id ? store.get("testimonies", []).find(x => x.id === id) : null;
    const cur = t || { type: "testimony", date: todayKey(), title: "", text: "" };
    openSheet(`<h3>${t ? "Edit testimony" : "New testimony"}</h3>
      <div class="form">
        <label>Type<select id="tType">${Object.entries(TTYPES).map(([k, l]) => `<option value="${k}" ${k === cur.type ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label>Date<input type="date" id="tDate" value="${esc(cur.date)}"></label>
        <label>Title<input type="text" id="tTitle" maxlength="120" placeholder="e.g. Passed my exam" value="${esc(cur.title)}"></label>
        <label>What happened?<textarea id="tText" placeholder="Write it down so you never forget what God did…">${esc(cur.text)}</textarea></label>
      </div>
      <button class="btn block" id="tSave">Save</button>
      ${t ? `<button class="btn ghost block" id="tDel" style="margin-top:8px">Delete</button>` : ""}
      <button class="btn ghost block" data-close style="margin-top:8px">Cancel</button>`);
    $("#tSave").onclick = () => {
      const text = $("#tText").value.trim(), title = $("#tTitle").value.trim();
      if (!text && !title) return toast("Write a few words first.");
      const all = store.get("testimonies", []);
      const rec = { id: t ? t.id : "t" + Date.now().toString(36), type: $("#tType").value, date: $("#tDate").value || todayKey(), title, text, thanks: t ? t.thanks || 0 : 0, created: t ? t.created : Date.now() };
      const i = all.findIndex(x => x.id === rec.id);
      if (i >= 0) all[i] = rec; else all.push(rec);
      if (!store.set("testimonies", all)) return;
      closeSheet(); toast(t ? "Saved" : "Testimony saved. Glory to God."); route();
    };
    const del = $("#tDel");
    if (del) del.onclick = () => {
      if (!confirm("Delete this testimony?")) return;
      store.set("testimonies", store.get("testimonies", []).filter(x => x.id !== t.id));
      closeSheet(); route();
    };
  }

  function thank(id) {
    const all = store.get("testimonies", []);
    const t = all.find(x => x.id === id); if (!t) return;
    t.thanks = (t.thanks || 0) + 1;
    store.set("testimonies", all);
    toast("Thank You, Lord.");
    const y = window.scrollY; route(); window.scrollTo(0, y);
  }


  // ---------- journal ----------
  const PROMPTS = [
    "What is God saying to you through today's verse?",
    "What are you thankful for today?",
    "Where did you see God at work this week?",
    "What are you trusting God for right now?",
    "What worry can you hand over to God today?",
    "What did you learn about God's character today?",
    "Who can you pray for, and what will you ask?",
    "What step of obedience is God asking of you?",
    "Write a prayer about what is on your heart.",
    "Which promise of God are you holding on to?",
    "What would you like to remember about today?",
    "How has God been faithful to you this year?",
    "What is one area where you need wisdom?",
    "What do you want God to do in your work or studies?"
  ];
  const journal = () => store.get("journal", []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.created || 0) - (a.created || 0));
  let jq = "";

  function renderJournal() {
    const all = journal();
    const prompt = PROMPTS[dayNum() % PROMPTS.length];
    const t = todaysPicks(), v = byId(t.v);
    const q = jq.toLowerCase();
    const list = q ? all.filter(e => [e.title, e.text, e.ref].join(" ").toLowerCase().includes(q)) : all;
    let month = "";
    const rows = list.map(e => {
      const m = new Date(e.date + "T12:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      const head = m !== month ? `<h4 class="month">${esc(m)}</h4>` : ""; month = m;
      return `${head}<article class="jentry">
        <div class="jhead"><span class="jdate">${esc(new Date(e.date + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }))}</span><button class="icon-btn" data-edit-j="${esc(e.id)}" aria-label="Edit entry">${icon("edit")}</button></div>
        ${e.title ? `<h3>${esc(e.title)}</h3>` : ""}
        ${e.ref ? `<p class="jref">${(() => { const r = parseRef(e.ref); return r ? `<a href="#${bHash(r.b, r.c, r.v)}">${esc(e.ref)}</a>` : esc(e.ref); })()}</p>` : ""}
        <div class="jtext clamp" id="j_${esc(e.id)}">${esc(e.text)}</div>
        <button class="more-link" data-expand="j_${esc(e.id)}">Read more</button>
      </article>`;
    }).join("");
    view.innerHTML = `<header class="page-head"><h1>Journal</h1><p class="lead">A private place to write what God is saying to you.</p></header>
      ${notesTabs("journal")}
      <section class="band prompt">
        <div class="block-head"><h2>Today's prompt</h2></div>
        <p class="prompt-q">${esc(prompt)}</p>
        <div class="btn-row"><button class="btn small" id="jPrompt">Write about this</button>${v ? `<button class="btn ghost small" id="jVerse">Use today's verse</button>` : ""}</div>
      </section>
      <div class="block-head jlist-head"><h2>Your entries</h2><button class="text-btn" id="jNew">${svg('<path d="M12 5v14M5 12h14"/>')}<span>New entry</span></button></div>
      ${all.length > 4 ? `<input type="search" id="jq" class="search" placeholder="Search your journal" value="${esc(jq)}" autocomplete="off">` : ""}
      ${all.length ? (list.length ? rows : `<p class="hint center">No entries match “${esc(jq)}”.</p>`)
        : `<div class="empty"><p>Your journal is empty.</p><p class="hint">Write a few lines after you pray. Entries stay on your phone.</p></div>`}`;
    $("#jNew").onclick = () => editJournal(null);
    $("#jPrompt").onclick = () => editJournal(null, { prompt });
    const jv = $("#jVerse"); if (jv) jv.onclick = () => editJournal(null, { ref: v.ref, prompt: vText(v).replace(/^[“"]+|[”"]+$/g, "") + " — " + v.ref });
    const s = $("#jq"); if (s) s.oninput = () => { jq = s.value; const pos = s.selectionStart; renderJournal(); const n = $("#jq"); n.focus(); n.setSelectionRange(pos, pos); };
    view.querySelectorAll("[data-edit-j]").forEach(b => b.onclick = () => editJournal(b.dataset.editJ));
    fixClamps();
  }

  function editJournal(id, pre) {
    const e = id ? store.get("journal", []).find(x => x.id === id) : null;
    const cur = e || { date: todayKey(), title: "", ref: (pre && pre.ref) || "", text: "" };
    openSheet(`<h3>${e ? "Edit entry" : "New entry"}</h3>
      ${pre && pre.prompt ? `<p class="prompt-in">${esc(pre.prompt)}</p>` : ""}
      <div class="form">
        <label>Date<input type="date" id="jDate" value="${esc(cur.date)}"></label>
        <label><span>Title <span class="field-note">(optional)</span></span><input type="text" id="jTitle" maxlength="120" value="${esc(cur.title)}" placeholder="e.g. Peace before my exam"></label>
        <label><span>Scripture <span class="field-note">(optional)</span></span><input type="text" id="jRef" maxlength="60" value="${esc(cur.ref)}" placeholder="e.g. 1 John 1:5"></label>
        <label>Entry<textarea id="jText" class="tall" placeholder="Write freely…">${esc(cur.text)}</textarea></label>
      </div>
      <button class="btn block" id="jSave">Save</button>
      ${e ? `<button class="btn ghost block" id="jDel" style="margin-top:8px">Delete</button>` : ""}
      <button class="btn ghost block" data-close style="margin-top:8px">Cancel</button>`);
    $("#jSave").onclick = () => {
      const text = $("#jText").value.trim(), title = $("#jTitle").value.trim();
      if (!text && !title) return toast("Write a few words first.");
      const all = store.get("journal", []);
      const rec = { id: e ? e.id : "j" + Date.now().toString(36), date: $("#jDate").value || todayKey(), title, ref: $("#jRef").value.trim(), text, prompt: e ? e.prompt : (pre && pre.prompt) || "", created: e ? e.created : Date.now() };
      const i = all.findIndex(x => x.id === rec.id);
      if (i >= 0) all[i] = rec; else all.push(rec);
      if (!store.set("journal", all)) return;
      closeSheet(); toast("Saved to your journal"); route();
    };
    const del = $("#jDel");
    if (del) del.onclick = () => {
      if (!confirm("Delete this journal entry?")) return;
      store.set("journal", store.get("journal", []).filter(x => x.id !== e.id));
      closeSheet(); route();
    };
  }

  // ---------- your own wording for a verse ----------
  const wordingBtn = v => `<button class="icon-btn ${myVerses()[v.ref] ? "on" : ""}" data-wording="${esc(v.ref)}" aria-label="Add your own wording">${icon("edit")}</button>`;

  function editWording(ref) {
    const all = myVerses(), cur = all[ref] || {};
    const used = Object.keys(cur);
    const first = MY_VERSIONS.find(x => !used.includes(x)) || "TPT";
    openSheet(`<h3>${esc(ref)}</h3>
      <p class="hint">Copy this verse from your Bible app (YouVersion has TPT and the Amplified) and paste it here. The app will show your wording for this verse from now on.</p>
      ${used.length ? `<div class="saved-wording">${used.map(ver => `<div class="sw-item"><div class="sw-head"><b>${esc(ver)}</b><button class="text-btn quiet" data-delwording="${esc(ver)}">Remove</button></div><p>${esc(cur[ver])}</p></div>`).join("")}</div>` : ""}
      <div class="form">
        <label>Version<select id="wVer">${MY_VERSIONS.map(x => `<option ${x === first ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>Verse text<textarea id="wText" placeholder="Paste the verse here"></textarea></label>
      </div>
      <button class="btn block" id="wSave">Save wording</button>
      <button class="btn ghost block" data-close>Cancel</button>`);
    const fill = () => { $("#wText").value = cur[$("#wVer").value] || ""; };
    $("#wVer").onchange = fill; fill();
    $("#wSave").onclick = () => {
      const text = $("#wText").value.trim().replace(/^["“]|["”]$/g, "").trim();
      if (text.length < 5) return toast("Paste the verse first.");
      const ver = $("#wVer").value;
      const a = myVerses(); a[ref] = Object.assign(a[ref] || {}, { [ver]: text });
      if (!store.set("myverses", a)) return;
      settings.useMine = true; saveSettings();
      closeSheet(); toast("Saved your " + ver + " wording"); const y = window.scrollY; route(); window.scrollTo(0, y);
    };
    document.querySelectorAll("[data-delwording]").forEach(b => b.onclick = () => {
      const a = myVerses(); if (a[ref]) { delete a[ref][b.dataset.delwording]; if (!Object.keys(a[ref]).length) delete a[ref]; }
      store.set("myverses", a); closeSheet(); toast("Removed"); const y = window.scrollY; route(); window.scrollTo(0, y);
    });
  }

  function renderTopics() {
    view.innerHTML = `<header class="page-head"><h1>Topics</h1><p class="lead">Choose what you're believing God for.</p></header>
      <nav class="list">${TOPICS.map(t => {
        const n = ALL.filter(x => (x.topics || []).includes(t.id) && x.kind !== "word").length;
        return `<a href="#topic/${t.id}"><span class="name">${esc(t.name)}</span><span class="meta">${n}</span>${icon("chev")}</a>`;
      }).join("")}</nav>`;
  }

  let topicTab = "decl";
  function renderTopic(id) {
    const t = TOPICS.find(x => x.id === id); if (!t) return go("topics");
    const tabs = [["decl", "Declarations"], ["verse", "Verses"], ["prayer", "Prayers"], ["word", "Devotionals"]];
    const list = ofKind(topicTab, id);
    const isFocus = focusToday() === id;
    view.innerHTML = `<a class="back" href="#topics">Topics</a>
      <header class="page-head"><h1>${esc(t.name)}</h1>
        <div class="head-meta">${isFocus ? `<span>Today's focus</span>` : `<button class="link" data-focus="${id}">Make this today's focus</button>`}</div>
      </header>
      <div class="seg">${tabs.map(([k, l]) => `<button class="${k === topicTab ? "on" : ""}" data-ttab="${k}">${l}</button>`).join("")}</div>
      ${topicTab === "word"
        ? (list.length ? list.map(w => wordCard(w, false)).join("") : `<div class="empty"><p>No devotionals for this topic yet.</p></div>`)
        : (list.length ? `<section class="plain-list">${list.map(itemRow).join("")}</section>` : `<div class="empty"><p>Nothing here yet.</p><p class="hint">Add a document from More to fill this topic.</p></div>`)}`;
    view.querySelectorAll("[data-ttab]").forEach(b => b.onclick = () => { topicTab = b.dataset.ttab; renderTopic(id); });
    fixClamps();
  }

  function itemRow(it) {
    let inner = "";
    if (it.kind === "verse") inner = `<p class="t">${esc(vText(it))}</p><span class="ref-sm">${esc(it.ref)}${vLabel(it)}</span>`;
    else if (it.kind === "decl") inner = `<p class="t">${esc(it.text)}</p>${it.ref ? `<span class="ref-sm">${esc(it.ref)}</span>` : ""}`;
    else if (it.kind === "prayer") inner = `<h3>${esc(it.title)}</h3><div class="prayer clamp" id="pr_${esc(it.id)}">${esc(it.text)}</div><button class="more-link" data-expand="pr_${esc(it.id)}">Read the full prayer</button>`;
    else if (it.kind === "word") inner = `<a href="#word/${esc(it.id)}" class="plain"><h3>${esc(it.title)}</h3></a><span class="ref-sm">${esc(it.ref)}</span>`;
    return `<div class="item"><div class="body">${inner}${it.src ? `<p class="src">${esc(it.src)}</p>` : ""}</div><div class="item-actions">${it.kind === "verse" ? wordingBtn(it) : ""}${heart(it.id)}</div></div>`;
  }

  let savedTab = "saved";
  function renderSaved() {
    const items = saved().map(byId).filter(Boolean);
    const hl = Object.entries(highlights()).map(([k, x]) => ({ k: k.split(".").map(Number), ...x }))
      .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2]);
    if (!hl.length) savedTab = "saved";
    const tabs = hl.length ? `<div class="seg">${[["saved", "Saved"], ["hl", "Highlights"]].map(([k, l]) => `<button class="${k === savedTab ? "on" : ""}" data-stab="${k}">${l}</button>`).join("")}</div>` : "";
    const savedHtml = items.length ? `<section class="plain-list">${items.map(itemRow).join("")}</section>`
      : `<div class="empty"><p>Nothing saved yet.</p><p class="hint">Tap the heart on anything to keep it here.</p></div>`;
    const hlHtml = `<section class="plain-list">${hl.map(x => `<a class="hit hl-item hl-${x.c}" href="#${bHash(x.k[0], x.k[1], x.k[2])}"><span class="ref-sm">${esc(x.ref)}${x.ver ? " · " + esc(x.ver) : ""}</span><p class="t">${esc(x.text)}</p></a>`).join("")}</section>`;
    view.innerHTML = `<a class="back" href="#more">More</a><header class="page-head"><h1>Saved</h1><p class="lead">${savedTab === "hl" ? "Verses you've highlighted in the Bible. Tap one to read it in context." : "Verses, declarations and prayers you want to keep close."}</p></header>
      ${tabs}${savedTab === "hl" ? hlHtml : savedHtml}`;
    view.querySelectorAll("[data-stab]").forEach(b => b.onclick = () => { savedTab = b.dataset.stab; renderSaved(); });
    fixClamps();
  }


  function renderWord(id) {
    const w = byId(id); if (!w) return go("saved");
    view.innerHTML = `<a class="back" href="#saved">Saved</a>` + wordCard(w, false);
  }

  function renderMore() {
    const docs = store.get("imports", []);
    view.innerHTML = `<header class="page-head"><h1>More</h1><p class="lead">Personalise the app, set a reminder and add your own documents.</p></header>

      <nav class="list top-list"><a href="#saved"><span class="name">Saved &amp; highlights</span><span class="meta">${saved().filter(byId).length + Object.keys(highlights()).length}</span>${icon("chev")}</a></nav>

      <section class="block">
        <h2>Personalise</h2>
        <div class="form">
          <label>Your name<input type="text" id="nameIn" maxlength="30" value="${esc(settings.name)}" placeholder="Your name"></label>
          <label>Daily verse version<select id="bibleIn"><option value="nkjv" ${settings.bible === "nkjv" ? "selected" : ""}>New King James (NKJV)</option><option value="kjv" ${settings.bible === "kjv" ? "selected" : ""}>King James (KJV)</option></select></label>
          ${(() => { const n = Object.keys(myVerses()).length; return `<label>Your own wording<select id="mineIn">
            <option value="off" ${!settings.useMine ? "selected" : ""}>Don't use</option>
            ${["TPT", "AMP"].map(x => `<option value="${x}" ${settings.useMine && settings.prefer === x ? "selected" : ""}>Use it, ${x} first</option>`).join("")}
          </select><span class="field-note">${n ? `You've added your own wording for ${plural(n, "verse")}.` : "Tap the pencil on any verse to paste TPT, Amplified or another version."}</span></label>`; })()}
        </div>
        <div class="lbl">Appearance</div>
        <div class="seg">${[["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => `<button class="${settings.mode === k ? "on" : ""}" data-mode="${k}">${l}</button>`).join("")}</div>
        <div class="lbl">Theme</div>
        <div class="swatches">${Object.entries(window.THEMES).map(([k, t]) => `<button class="swatch ${settings.theme === k ? "on" : ""}" data-theme="${k}" style="--sw:${t.light.accent};--sw2:${t.dark.accent}"><span></span>${t.name}</button>`).join("")}</div>
      </section>

      ${ED.welcome && !isStandalone() ? `<section class="block"><h2>Install the app</h2><p class="hint">Add Daily Word to your home screen so it opens like an app and works offline.</p>${installHelp()}</section>` : ""}

      <section class="block">
        <h2>Daily reminder</h2>
        <p class="hint">${isAndroid ? "Google Calendar" : "Your phone's Calendar"} will remind you at this time every day, even without data.</p>
        <div class="setting-row"><label for="rtime">Remind me at</label><input type="time" id="rtime" value="${esc(settings.time)}"></div>
        ${isAndroid
          ? `<button class="btn block" id="gcalBtn">Add daily reminder to Google Calendar</button>`
          : `<button class="btn block" id="icsBtn">Add daily reminder to Calendar</button>`}
        <details><summary>Other ways to be reminded</summary>
          <ol>
            ${isAndroid
              ? `<li><b>Calendar file:</b> <button class="link" id="icsBtn">download a reminder file</button> and open it with your Calendar app.</li>
                 <li><b>Alarm:</b> in the Clock app, add a daily alarm labelled “Pray – open Daily Word”.</li>`
              : `<li><b>Shortcuts:</b> open the Shortcuts app → Automation → New → Time of Day → choose your time, Daily → action “Open URLs” → paste this app's link → set it to Run Immediately.</li>
                 <li><b>Google Calendar:</b> <button class="link" id="gcalBtn">add a daily event</button> (needs data once).</li>
                 <li><b>Alarm:</b> in the Clock app, add a daily alarm labelled “Pray – open Daily Word”.</li>`}
          </ol>
        </details>
      </section>

      <section class="block">
        <h2>Add a document</h2>
        <p class="hint">Add a devotional, prayer or confession as a PDF or Word file. Its verses, declarations and prayers join your daily readings and topics.</p>
        <label class="btn block file">Choose PDF or Word file<input type="file" id="fileIn" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" multiple></label>
        <details><summary>Or paste text instead</summary>
          <textarea id="pasteIn" placeholder="Paste a prayer, confessions or a devotional here…"></textarea>
          <button class="btn ghost small" id="pasteBtn">Add this text</button>
        </details>
        <p class="hint small">Files stay on your phone. Nothing is uploaded.</p>
      </section>

      ${docs.length ? `<section class="block"><h2>My added documents</h2>
        ${docs.map(d => `<div class="doc"><div class="n"><b>${esc(d.title || d.name)}</b><small>${plural(d.verses.length, "verse")} · ${plural(d.declarations.length, "declaration")} · ${plural(d.prayers.length, "prayer")}${d.word ? " · 1 word" : ""}</small></div><button class="btn ghost small" data-deldoc="${esc(d.id)}">Remove</button></div>`).join("")}
      </section>` : ""}

      <section class="block">
        <h2>Text size</h2>
        <div class="setting-row"><button class="btn ghost small" id="fsDown" aria-label="Smaller text">A−</button><span>${Math.round(settings.fs * 100)}%</span><button class="btn ghost small" id="fsUp" aria-label="Larger text">A+</button></div>
      </section>

      <section class="block">
        <h2>Backup</h2>
        <p class="hint">Keeps your documents, testimonies, journal, saved items, highlights and streak safe if you change phones.</p>
        <div class="btn-row"><button class="btn ghost small" id="expBtn">Save a backup</button><label class="btn ghost small file">Restore<input type="file" id="impBackup" accept=".json,application/json"></label></div>
      </section>

      <p class="fine">Scripture taken from the New King James Version®. Copyright © 1982 by Thomas Nelson. Used by permission. All rights reserved. KJV, BSB, WEB and ASV texts are public domain. NIV, NKJV, AMP, TPT and other versions open in YouVersion. Wording you paste in stays on your phone. Devotionals: In One Accord, Ps L Sifuba.<br>v<span id="ver"></span></p>
    `;
    $("#ver").textContent = window.APP_VERSION || "1";
    $("#nameIn").onchange = e => { settings.name = e.target.value.trim(); saveSettings(); toast(settings.name ? "Hello, " + settings.name : "Saved"); };
    $("#mineIn").onchange = e => { const v = e.target.value; settings.useMine = v !== "off"; if (v !== "off") settings.prefer = v; saveSettings(); toast("Saved"); };
    $("#bibleIn").onchange = e => { settings.bible = e.target.value; saveSettings(); toast("Verses now in " + e.target.value.toUpperCase()); };
    view.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { settings.mode = b.dataset.mode; saveSettings(); window.applyTheme(); renderMore(); });
    view.querySelectorAll("[data-theme]").forEach(b => b.onclick = () => { settings.theme = b.dataset.theme; saveSettings(); window.applyTheme(); renderMore(); });
    $("#rtime").onchange = e => { settings.time = e.target.value || "06:00"; saveSettings(); };
    $("#icsBtn").onclick = downloadIcs;
    $("#gcalBtn").onclick = googleCalendar;
    const ib = $("#installBtn"); if (ib) ib.onclick = async () => { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; if (r.outcome === "accepted") toast("Installed. Find Daily Word on your home screen."); renderMore(); };
    $("#fileIn").onchange = e => handleFiles([...e.target.files]);
    $("#pasteBtn").onclick = () => { const t = $("#pasteIn").value.trim(); if (t.length < 20) return toast("Paste a bit more text first."); previewImport([{ name: "Pasted text " + new Date().toLocaleDateString("en-ZA"), text: t }]); };
    view.querySelectorAll("[data-deldoc]").forEach(b => b.onclick = () => {
      if (!confirm("Remove this document and everything taken from it?")) return;
      store.set("imports", store.get("imports", []).filter(d => d.id !== b.dataset.deldoc));
      buildLibrary(); todaysPicks(true); renderMore(); toast("Removed");
    });
    $("#fsDown").onclick = () => setFs(-0.1);
    $("#fsUp").onclick = () => setFs(0.1);
    $("#expBtn").onclick = exportBackup;
    $("#impBackup").onchange = e => importBackup(e.target.files[0]);
  }

  function setFs(d) { settings.fs = Math.min(1.5, Math.max(0.8, Math.round((settings.fs + d) * 10) / 10)); saveSettings(); document.documentElement.style.setProperty("--fs", settings.fs); renderMore(); }

  // ---------- import ----------
  async function handleFiles(files) {
    if (!files.length) return;
    toast("Reading " + (files.length > 1 ? files.length + " files" : files[0].name) + "…");
    const out = [];
    for (const f of files) {
      try { out.push({ name: f.name, text: await Importer.readFile(f) }); }
      catch (e) { console.error(e); toast((e && e.message) || "Couldn't read " + f.name); }
    }
    if (out.length) previewImport(out);
  }

  let pending = [];
  function previewImport(texts) {
    pending = texts.map(({ name, text }) => {
      const r = Importer.parse(text, name);
      return Object.assign(r, { id: "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, added: todayKey() });
    });
    const total = pending.reduce((a, r) => a + r.verses.length + r.declarations.length + r.prayers.length + (r.word ? 1 : 0), 0);
    openSheet(`<h3>Found in your ${pending.length > 1 ? "documents" : "document"}</h3>
      ${pending.map(r => `<div style="margin:10px 0 14px"><b>${esc(r.title)}</b>
        <div class="stat"><span>${plural(r.verses.length, "verse")}</span><span>${plural(r.declarations.length, "declaration")}</span><span>${plural(r.prayers.length, "prayer")}</span>${r.word ? "<span>1 word</span>" : ""}</div>
        <div class="note">Topics: ${(r.docTopics.length ? r.docTopics : ["faith"]).map(t => esc(topicName(t))).join(", ")}</div>
        ${r.declarations[0] ? `<p class="note" style="margin-top:6px">e.g. “${esc(r.declarations[0][0].slice(0, 140))}”</p>` : r.verses[0] ? `<p class="note" style="margin-top:6px">e.g. “${esc(r.verses[0][1].slice(0, 140))}”</p>` : ""}
      </div>`).join("")}
      ${total ? `<button class="btn block" id="confirmImp">Add to my app</button>` : `<p>Nothing usable was found. Try a different file, or paste the text instead.</p>`}
      <button class="btn ghost block" data-close style="margin-top:8px">Cancel</button>`);
    const c = $("#confirmImp");
    if (c) c.onclick = () => {
      const docs = store.get("imports", []);
      pending.forEach(r => docs.push({ id: r.id, name: r.name, title: r.title, added: r.added, verses: r.verses, declarations: r.declarations, prayers: r.prayers, word: r.word }));
      if (!store.set("imports", docs)) return;
      buildLibrary(); todaysPicks(true); closeSheet();
      toast("Added! Today has been refreshed with your new content.");
      go("today");
    };
  }

  function googleCalendar() {
    const [hh, mm] = (settings.time || "06:00").split(":");
    const d = new Date(); d.setDate(d.getDate() + 1);
    const ds = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +hh, +mm + 15);
    const url = location.href.split("#")[0];
    const q = new URLSearchParams({ action: "TEMPLATE", text: "Time to pray – Daily Word", details: "Open Daily Word for today's verse, declarations and prayer.\n" + url,
      dates: `${ds}T${hh}${mm}00/${ds}T${pad(end.getHours())}${pad(end.getMinutes())}00`, recur: "RRULE:FREQ=DAILY", ctz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Johannesburg" });
    window.open("https://calendar.google.com/calendar/render?" + q.toString(), "_blank");
  }

  // ---------- install & welcome (family copy) ----------
  function installHelp() {
    if (isStandalone()) return "";
    if (installEvt) return `<button class="btn block" id="installBtn">Install Daily Word on this phone</button>`;
    if (isIOS) return `<ol class="steps-num"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (the square with an arrow).</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`;
    return `<ol class="steps-num"><li>Open this page in <b>Chrome</b>.</li><li>Tap the <b>⋮</b> menu at the top right.</li><li>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</li></ol>`;
  }
  function welcome() {
    if (!ED.welcome || store.get("welcomed", false)) return;
    openSheet(`<h3>Welcome to Daily Word</h3>
      <p>A verse, declarations and a prayer every day, plus the Bible, a journal and your testimonies. It works without data.</p>
      <div class="form"><label>What should we call you?<input type="text" id="wName" maxlength="30" placeholder="Your name" autocomplete="given-name"></label></div>
      ${isStandalone() ? "" : `<div class="lbl">Put it on your home screen</div>${installHelp()}`}
      <p class="note">Everything you write or add stays private on your phone.</p>
      <button class="btn block" id="wGo">Start</button>`);
    const ib = $("#installBtn"); if (ib) ib.onclick = async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; ib.remove(); };
    $("#wGo").onclick = () => { settings.name = $("#wName").value.trim(); saveSettings(); store.set("welcomed", true); closeSheet(); route(); };
  }

  // ---------- reminder (.ics) ----------
  function downloadIcs() {
    const [hh, mm] = (settings.time || "06:00").split(":");
    const d = new Date(); d.setDate(d.getDate() + (new Date().getHours() * 60 + new Date().getMinutes() >= (+hh) * 60 + (+mm) ? 1 : 0));
    const ds = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const url = location.href.split("#")[0];
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Daily Word//Prayer Reminder//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:daily-word-prayer-" + ds + "@dailyword",
      "DTSTAMP:" + now,
      "DTSTART:" + ds + "T" + hh + mm + "00",
      "DURATION:PT15M",
      "RRULE:FREQ=DAILY",
      "SUMMARY:Time to pray – Daily Word",
      "DESCRIPTION:Open Daily Word for today's verse\\, declarations and prayer.\\n" + url,
      "URL:" + url,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Time to pray", "TRIGGER:PT0M", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR"
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "daily-prayer-reminder.ics";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast("Tap “Add All” in the Calendar screen that opens.");
  }

  // ---------- backup ----------
  function exportBackup() {
    const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(P)) data[k.slice(P.length)] = localStorage.getItem(k); }
    const blob = new Blob([JSON.stringify({ app: "daily-word", date: todayKey(), data })], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "daily-word-backup-" + todayKey() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
  }
  async function importBackup(f) {
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== "daily-word") throw new Error();
      Object.entries(j.data).forEach(([k, v]) => localStorage.setItem(P + k.replace(/^dwf?\./, ""), v));
      toast("Backup restored"); setTimeout(() => location.reload(), 600);
    } catch { toast("That isn't a Daily Word backup file."); }
  }

  // ---------- Bible reader ----------
  // Full text is loaded from bible/<ver>.json: an array of 66 books → chapters → verses (index = verse − 1).
  const BOOKS = ["Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel","1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalms","Proverbs","Ecclesiastes","Song of Solomon","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos","Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi","Matthew","Mark","Luke","John","Acts","Romans","1 Corinthians","2 Corinthians","Galatians","Ephesians","Philippians","Colossians","1 Thessalonians","2 Thessalonians","1 Timothy","2 Timothy","Titus","Philemon","Hebrews","James","1 Peter","2 Peter","1 John","2 John","3 John","Jude","Revelation"];
  const BVERS = {
    bsb: { short: "BSB", name: "Berean Standard Bible", note: "Modern, clear English" },
    web: { short: "WEB", name: "World English Bible", note: "Modern English, a little more literal" },
    kjv: { short: "KJV", name: "King James Version", note: "Traditional wording" },
    asv: { short: "ASV", name: "American Standard Version", note: "Classic, close to the KJV" }
  };
  // Copyrighted versions can't be stored in the app; these open the same passage in YouVersion (needs data).
  const USFM = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
  const YV = [["NIV", 111], ["NKJV", 114], ["AMP", 1588], ["AMPC", 8], ["TPT", 1849], ["ESV", 59], ["NLT", 116], ["MSG", 97]];
  const yvLinks = (b, c, v) => YV.map(([n, id]) => `<a class="chip" target="_blank" rel="noopener" href="https://www.bible.com/bible/${id}/${USFM[b]}.${c}${v ? "." + v : ""}.${n}">${n}</a>`).join("");
  const ALIAS = { psalm: 18, ps: 18, pss: 18, song: 21, songs: 21, sos: 21, canticles: 21, mt: 39, mk: 40, lk: 41, jn: 42, jhn: 42, jas: 58, jm: 58, phm: 56, philem: 56, jude: 64, judg: 6, rev: 65, revelations: 65, eccl: 20, qoh: 20, ezek: 25, eze: 25 };
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  function findBook(s) {
    const n = norm(s.replace(/^(i{1,3})\s+/i, m => ({ i: "1", ii: "2", iii: "3" }[m.trim().toLowerCase()]) + " "));
    if (!n) return -1;
    if (n in ALIAS) return ALIAS[n];
    const exact = BOOKS.findIndex(b => norm(b) === n); if (exact >= 0) return exact;
    return BOOKS.findIndex(b => norm(b).startsWith(n));
  }
  function parseRef(q) {
    const m = String(q).trim().match(/^((?:[1-3]|i{1,3})?\s*[a-z][a-z .]*?)\.?\s*(\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?\s*$/i);
    if (!m) return null;
    const b = findBook(m[1]); if (b < 0) return null;
    return { b, c: +m[2], v: m[3] ? +m[3] : 0, v2: m[4] ? +m[4] : 0 };
  }
  const bver = () => (BVERS[settings.bver] ? settings.bver : "bsb");
  const BIB = {};
  const loading = {};
  function loadBible(ver) {
    if (BIB[ver]) return Promise.resolve(BIB[ver]);
    if (!loading[ver]) loading[ver] = fetch("bible/" + ver + ".json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => (BIB[ver] = d)).finally(() => { delete loading[ver]; });
    return loading[ver];
  }
  // Highlights are kept per verse position (book.chapter.verse), so they show in every translation.
  const HL = [["yellow", "Yellow"], ["green", "Green"], ["blue", "Blue"], ["pink", "Pink"], ["purple", "Purple"]];
  const hlKey = (b, c, v) => `${b}.${c}.${v}`;
  const highlights = () => store.get("hl", {});
  const bpos = () => Object.assign({ b: 42, c: 1 }, store.get("bpos", {}));
  const bibleId = (ver, b, c, v) => `b:${ver}:${b}.${c}.${v}`;
  const bRef = (b, c, v) => `${b === 18 ? "Psalm" : BOOKS[b]} ${c}${v ? ":" + v : ""}`;
  const bHash = (b, c, v) => `bible/${b + 1}.${c}${v ? "." + v : ""}`;
  const ctxLink = ref => { const r = parseRef(ref); return r ? `<a class="ctx" href="#${bHash(r.b, r.c, r.v)}">Read the chapter</a>` : ""; };

  function bibleShell(inner, title) {
    return `<header class="bible-bar">
        <button class="bk" id="bkBtn" aria-label="Choose book and chapter">${title}<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>
        <button class="ver-btn" id="verBtn" aria-label="Change translation">${BVERS[bver()].short}</button>
        <a class="icon-btn" href="#bible/search" aria-label="Search the Bible">${svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>')}</a>
      </header>${inner}`;
  }
  function bindBibleBar() {
    $("#bkBtn").onclick = () => bookPicker();
    $("#verBtn").onclick = () => {
      openSheet(`<h3>Translation</h3><p class="note">Complete Bibles that work without data once opened.</p>
        <div class="choice-list">${Object.entries(BVERS).map(([k, x]) => `<button class="${k === bver() ? "on" : ""}" data-bver="${k}"><span><b>${x.name} (${x.short})</b><br><small class="note">${x.note}</small></span>${k === bver() ? icon("check") : ""}</button>`).join("")}</div>
        <h4>Other versions</h4><p class="note">These open ${esc(bRef(bpos().b, bpos().c))} in YouVersion and need data.</p>
        <div class="chips">${yvLinks(bpos().b, bpos().c)}</div>`);
      document.querySelectorAll("[data-bver]").forEach(b => b.onclick = () => { settings.bver = b.dataset.bver; saveSettings(); closeSheet(); route(); });
    };
  }

  function renderBible(arg) {
    if (arg === "search") return renderBibleSearch();
    const ver = bver();
    if (!BIB[ver]) {
      view.innerHTML = bibleShell(`<div class="empty"><p>Opening the Bible…</p></div>`, "Bible");
      bindBibleBar();
      const want = location.hash;
      loadBible(ver).then(() => { if (location.hash === want) renderBible(arg); })
        .catch(() => { if (location.hash !== want) return; view.innerHTML = bibleShell(`<div class="empty"><p>Couldn't open the ${BVERS[ver].short}.</p><p class="hint">Connect to data or Wi‑Fi once so it can be saved to your phone. After that it works offline.</p></div>`, "Bible"); bindBibleBar(); });
      return;
    }
    const data = BIB[ver];
    let { b, c } = bpos(), hv = 0, hv2 = 0;
    if (arg) { const [x, y, z, w] = arg.split(".").map(Number); if (x >= 1 && x <= 66) { b = x - 1; c = y || 1; hv = z || 0; hv2 = w || 0; } }
    c = Math.min(Math.max(1, c), data[b].length);
    store.set("bpos", { b, c });
    const verses = data[b][c - 1];
    const savedSet = new Set(saved());
    const hls = highlights();
    const prev = c > 1 ? [b, c - 1] : b > 0 ? [b - 1, data[b - 1].length] : null;
    const next = c < data[b].length ? [b, c + 1] : b < 65 ? [b + 1, 1] : null;
    view.innerHTML = bibleShell(`
      <article class="chapter">
        <p class="ch-book">${esc(BOOKS[b])}</p>
        <h1 class="ch-num">${c}</h1>
        <ol class="scripture">${verses.map((t, i) => t ? `<li id="v${i + 1}" data-v="${i + 1}" class="${savedSet.has(bibleId(ver, b, c, i + 1)) ? "marked" : ""}${hls[hlKey(b, c, i + 1)] ? " hl-" + hls[hlKey(b, c, i + 1)].c : ""}${hv && i + 1 >= hv && i + 1 <= (hv2 || hv) ? " flash" : ""}"><sup>${i + 1}</sup>${esc(t)}</li>` : "").join("")}</ol>
      </article>
      <nav class="ch-nav">
        ${prev ? `<a href="#${bHash(prev[0], prev[1])}" class="prev"><small>Previous</small>${esc(bRef(prev[0], prev[1]))}</a>` : "<span></span>"}
        ${next ? `<a href="#${bHash(next[0], next[1])}" class="next"><small>Next</small>${esc(bRef(next[0], next[1]))}</a>` : "<span></span>"}
      </nav>
      <p class="fine">${BVERS[ver].name} (${BVERS[ver].short}), public domain. Tap a verse to highlight, save or share it.</p>`,
      esc(bRef(b, c)));
    bindBibleBar();
    view.querySelector(".scripture").onclick = e => { const li = e.target.closest("li[data-v]"); if (li) verseActions(b, c, +li.dataset.v, li); };
    if (hv) requestAnimationFrame(() => { const el = $("#v" + hv); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90); });
  }

  function verseActions(b, c, v, li) {
    const ver = bver(), text = BIB[ver][b][c - 1][v - 1], ref = bRef(b, c, v), id = bibleId(ver, b, c, v);
    const on = isSaved(id);
    const hk = hlKey(b, c, v), curHl = (highlights()[hk] || {}).c || "";
    document.querySelectorAll(".scripture li.sel").forEach(x => x.classList.remove("sel"));
    li.classList.add("sel");
    openSheet(`<p class="sheet-ref">${esc(ref)} · ${BVERS[ver].short}</p>
      <p class="sheet-verse">${esc(text)}</p>
      <div class="hl-row" role="group" aria-label="Highlight">
        ${HL.map(([k, name]) => `<button class="hl-dot hl-${k} ${curHl === k ? "on" : ""}" data-hl="${k}" aria-label="Highlight ${name}">${curHl === k ? icon("check") : ""}</button>`).join("")}
        ${curHl ? `<button class="hl-clear" data-hl="" aria-label="Remove highlight">Remove</button>` : ""}
      </div>
      <div class="actions">
        <button id="vaSave" class="${on ? "on" : ""}">${icon("heart", on)}<span>${on ? "Saved" : "Save"}</span></button>
        <button id="vaShare">${icon("share")}<span>Share</span></button>
        <button id="vaCopy">${svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>')}<span>Copy</span></button>
        <button id="vaMine">${icon("edit")}<span>My wording</span></button>
      </div>
      <div class="lbl yv-lbl">Read in another version <span class="field-note">(opens YouVersion)</span></div>
      <div class="chips">${yvLinks(b, c, v)}</div>`);
    const plain = `"${text}" — ${ref} ${BVERS[ver].short}`;
    const done = () => li.classList.remove("sel");
    $("#sheet .sheet-bg").addEventListener("click", done, { once: true });
    $("#vaSave").onclick = () => {
      const bv = store.get("bverses", {});
      if (!isSaved(id)) { bv[id] = { ref, text, ver: BVERS[ver].short }; store.set("bverses", bv); buildLibrary(); }
      toggleSave(id);
      if (!isSaved(id)) { delete bv[id]; store.set("bverses", bv); buildLibrary(); }
      li.classList.toggle("marked", isSaved(id)); done(); closeSheet();
    };
    document.querySelectorAll("[data-hl]").forEach(x => x.onclick = () => {
      const h = highlights(), col = x.dataset.hl;
      if (col) h[hk] = { c: col, ref, text, ver: BVERS[ver].short, t: Date.now() }; else delete h[hk];
      store.set("hl", h);
      HL.forEach(([k]) => li.classList.remove("hl-" + k));
      if (col) li.classList.add("hl-" + col);
      done(); closeSheet(); toast(col ? "Highlighted" : "Highlight removed");
    });
    $("#vaShare").onclick = async () => { done(); closeSheet(); try { if (navigator.share) await navigator.share({ text: plain }); else { await navigator.clipboard.writeText(plain); toast("Copied"); } } catch (e) {} };
    $("#vaCopy").onclick = async () => { done(); closeSheet(); try { await navigator.clipboard.writeText(plain); toast("Copied"); } catch (e) { toast("Couldn't copy on this device."); } };
    $("#vaMine").onclick = () => { done(); editWording(ref); };
  }

  function bookPicker(showBook, showCh) {
    const data = BIB[bver()];
    if (showBook != null && showCh && data) {
      const n = data[showBook][showCh - 1].length;
      openSheet(`<button class="text-btn quiet sheet-back" id="pkBack">${esc(BOOKS[showBook])}</button><h3>${esc(bRef(showBook, showCh))}</h3>
        <a class="btn ghost block whole" href="#${bHash(showBook, showCh)}">Read the whole chapter</a>
        <h4>Or go to a verse</h4>
        <div class="ch-grid">${Array.from({ length: n }, (_, i) => `<a href="#${bHash(showBook, showCh, i + 1)}">${i + 1}</a>`).join("")}</div>`);
      $("#pkBack").onclick = () => bookPicker(showBook);
      return;
    }
    if (showBook != null && data) {
      const n = data[showBook].length, cur = bpos();
      openSheet(`<button class="text-btn quiet sheet-back" id="pkBack">All books</button><h3>${esc(BOOKS[showBook])}</h3>
        <p class="note">Choose a chapter</p>
        <div class="ch-grid">${Array.from({ length: n }, (_, i) => `<button data-ch="${i + 1}" class="${cur.b === showBook && cur.c === i + 1 ? "on" : ""}">${i + 1}</button>`).join("")}</div>`);
      $("#pkBack").onclick = () => bookPicker();
      document.querySelectorAll("[data-ch]").forEach(x => x.onclick = () => bookPicker(showBook, +x.dataset.ch));
      return;
    }
    const cur = bpos().b;
    const col = (from, to) => BOOKS.slice(from, to).map((x, i) => `<button class="${from + i === cur ? "on" : ""}" data-book="${from + i}">${esc(x)}</button>`).join("");
    openSheet(`<h3>Books</h3>
      <h4>Old Testament</h4><div class="book-grid">${col(0, 39)}</div>
      <h4>New Testament</h4><div class="book-grid">${col(39, 66)}</div>`);
    document.querySelectorAll("[data-book]").forEach(x => x.onclick = () => bookPicker(+x.dataset.book));
  }

  let lastQ = "";
  function renderBibleSearch() {
    const ver = bver();
    view.innerHTML = `<a class="back" href="#bible">Bible</a>
      <header class="page-head"><h1>Search</h1></header>
      <input type="search" id="bq" class="search" placeholder="A word, phrase or reference, e.g. Psalm 91" value="${esc(lastQ)}" autocomplete="off" enterkeyhint="search">
      <div id="bres"></div>`;
    const input = $("#bq"), out = $("#bres");
    let t;
    const run = () => {
      const q = input.value.trim(); lastQ = q;
      const data = BIB[ver];
      if (!data) { out.innerHTML = `<p class="hint">Opening the Bible…</p>`; loadBible(ver).then(run).catch(() => (out.innerHTML = `<p class="hint">Connect to data once so the Bible can be saved to your phone.</p>`)); return; }
      if (!q) { out.innerHTML = ""; return; }
      let html = "";
      const r = parseRef(q);
      if (r && data[r.b] && r.c <= data[r.b].length) html += `<a class="go-ref" href="#${bHash(r.b, r.c, r.v, r.v2)}${r.v2 ? "." + r.v2 : ""}">Go to ${esc(bRef(r.b, r.c, r.v))}${r.v2 ? "–" + r.v2 : ""}${icon("chev")}</a>`;
      if (q.length >= 3 && !(r && /\d/.test(q))) {
        const ql = q.toLowerCase(), hits = []; let total = 0;
        for (let b = 0; b < 66; b++) for (let c = 0; c < data[b].length; c++) { const ch = data[b][c]; for (let v = 0; v < ch.length; v++) if (ch[v] && ch[v].toLowerCase().includes(ql)) { total++; if (hits.length < 150) hits.push([b, c + 1, v + 1, ch[v]]); } }
        const re = new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig");
        html += `<p class="hint res-count">${total ? (total > hits.length ? `Showing ${hits.length} of ${total} verses` : plural(total, "verse")) : "No verses found."}</p>`;
        html += `<div class="plain-list">${hits.map(([b, c, v, txt]) => `<a class="hit" href="#${bHash(b, c, v)}"><span class="ref-sm">${esc(bRef(b, c, v))}</span><p class="t">${esc(txt).replace(re, "<mark>$1</mark>")}</p></a>`).join("")}</div>`;
      } else if (!html) html = `<p class="hint">Type at least 3 letters.</p>`;
      out.innerHTML = html;
    };
    input.oninput = () => { clearTimeout(t); t = setTimeout(run, 250); };
    input.onkeydown = e => { if (e.key === "Enter") { clearTimeout(t); run(); input.blur(); } };
    run();
    if (!lastQ) setTimeout(() => input.focus(), 50);
  }

  // ---------- routing & events ----------
  function go(h) { location.hash = h; }
  function route() {
    if (window.speechSynthesis) window.speechSynthesis.cancel(); speaking = null;
    if (!$("#sheet").hidden) closeSheet();
    const h = location.hash.slice(1) || "today";
    const [page, arg] = h.split("/");
    document.querySelectorAll(".tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === (page === "topic" ? "topics" : page === "word" || page === "saved" ? "more" : page === "journal" ? "testimonies" : page)));
    if (page === "topics") renderTopics();
    else if (page === "topic") renderTopic(arg);
    else if (page === "saved") renderSaved();
    else if (page === "testimonies") renderTestimonies();
    else if (page === "word") renderWord(arg);
    else if (page === "more") renderMore();
    else if (page === "bible") renderBible(arg);
    else if (page === "journal") renderJournal();
    else renderToday();
    window.scrollTo(0, 0);
  }

  document.addEventListener("click", e => {
    const th = e.target.closest("[data-thank]"); if (th) { thank(th.dataset.thank); return; }
    if (e.target.closest("[data-new-t]")) { editTestimony(null); return; }
    const wd = e.target.closest("[data-wording]"); if (wd) { editWording(wd.dataset.wording); return; }
    const et = e.target.closest("[data-edit-t]"); if (et) { editTestimony(et.dataset.editT); return; }
    const s = e.target.closest("[data-save]"); if (s) { toggleSave(s.dataset.save, s); return; }
    const sh = e.target.closest("[data-share]"); if (sh) { share(sh.dataset.share); return; }
    const ex = e.target.closest("[data-expand]");
    if (ex) { const el = document.getElementById(ex.dataset.expand); if (el) el.classList.remove("clamp"); ex.remove(); return; }
    const f = e.target.closest("[data-focus]");
    if (f) { store.set("focus", { date: todayKey(), topic: f.dataset.focus }); todaysPicks(true); closeSheet(); toast("Today's focus: " + topicName(f.dataset.focus)); go("today"); route(); return; }
  });
  window.addEventListener("hashchange", route);

  // refresh when the app is reopened on a new day
  let lastDay = todayKey();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && todayKey() !== lastDay) { lastDay = todayKey(); route(); } });

  buildLibrary();
  route();
  welcome();

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
