// One NC released-form item, rebuilt as text, with the tools students use on the EOC:
// highlight/eliminate (multiple choice), an answer box (gridded response), and drag-and-drop
// (technology-enhanced). Used by the student In-Class Review tab and the teacher presenter view.
(function () {
  const E = window.EOC;
  E.DESMOS_NC = "https://www.desmos.com/testing/northcarolina/graphing";
  E.relItem = n => (window.EOC_RELEASED || []).find(i => i.n === +n);
  const TYPES = { MC: "Multiple choice", GR: "Gridded response", DD: "Drag and drop", TD: "Drag and drop" };
  const esc = E.esc;

  const mk = (scope, n) => `eoc_marks_${scope}_${n}`;
  E.relMarks = {
    get(scope, n) { try { return JSON.parse(E.store.get(mk(scope, n)) || "{}"); } catch (e) { return {}; } },
    set(scope, n, m) { E.store.set(mk(scope, n), JSON.stringify(m)); },
    clear(scope, n) { E.store.del(mk(scope, n)); },
  };

  // The student's current answer in the shape the server checks. null = not finished.
  E.relAnswer = function (n, scope) {
    const it = E.relItem(n), m = E.relMarks.get(scope, n);
    if (it.type === "MC") return m.sel || null;
    if (it.type === "GR") { const v = E.toNumber(m.gr); return (m.gr || "").trim() && v != null ? { raw: m.gr.trim(), v } : null; }
    if (it.type === "DD") { const a = m.dd || {}; return it.dd.zones.every(z => a[z.id]) ? a : null; }
    if (it.type === "TD") { const a = m.td || {}; return Object.keys(it.td.lists).every(b => a[b]) ? a : null; }
  };
  // Put a submitted answer back into the local marks (e.g. after a reload)
  E.relRestore = function (n, scope, ans) {
    if (ans == null) return;
    const it = E.relItem(n), m = E.relMarks.get(scope, n);
    if (it.type === "MC" && !m.sel) m.sel = ans;
    if (it.type === "GR" && !m.gr) m.gr = ans.raw;
    if (it.type === "DD" && !m.dd) m.dd = ans;
    if (it.type === "TD" && !m.td) m.td = ans;
    E.relMarks.set(scope, n, m);
  };
  // Human-readable version of a grouped answer label (for the post-reveal counts)
  E.relLabel = function (n, label) {
    const it = E.relItem(n);
    if (it.type === "MC" || it.type === "GR") return esc(label);
    const pairs = label.split(" ").map(s => s.split(":"));
    if (it.type === "DD") {
      const tile = id => (it.dd.tiles.find(t => t.id === id) || { html: "—" }).html;
      return pairs.map(([z, t]) => tile(t)).join(" | ");
    }
    return pairs.map(([b, o]) => ((it.td.lists[b] || []).find(x => x.id === o) || { html: "—" }).html).join(" ");
  };

  const OPTS = {};
  // opts: { scope, zoom, reveal: <answer key json>, locked, showCalcButton, original }
  E.renderReleased = function (n, opts = {}) {
    const it = E.relItem(n);
    if (!it) return `<div class="err">Question ${n} isn't available.</div>`;
    const scope = opts.scope || "s";
    OPTS[scope + n] = opts;
    let m = E.relMarks.get(scope, n); const out = new Set(m.out || []), key = opts.reveal, locked = !!(opts.locked || key);
    if (key && opts.fillKey && (it.type === "DD" || it.type === "TD")) m = { ...m, dd: key, td: key };
    let body;
    if (opts.original && it.orig) {
      const img = ([src, w, h], alt) => `<img src="${src}" alt="${alt}" style="width:min(100%,${Math.round(w / 2 * (opts.zoom || 1))}px);display:block;height:auto">`;
      body = `<div class="origbox"><div class="origtag">Original page view</div>${img(it.orig.stem, "Question " + n)}${(it.orig.choices || []).map(([id, src, w, h]) => img([src, w, h], "Choice " + id)).join("")}</div>`;
    } else {
      body = `<div class="rel-stem">${it.stem}</div>` + answerArea(it, m, out, key, locked);
    }
    return `<div class="rel nc" data-rel="${it.n}" data-scope="${scope}">
      <div class="rel-h"><span class="rel-num">Question ${it.n}</span>
        <span class="chip ${it.calc ? "calc" : "nocalc"}">${it.calc ? "📈 Calculator active" : "🚫 Calculator inactive"}</span>
        <span class="chip closed">${TYPES[it.type]}</span>${opts.extraHead || ""}</div>
      ${it.calc ? (opts.showCalcButton === false ? "" : `<button class="desmos" data-calc>📈 Open Desmos (NC test version)</button>`)
                : `<div class="nocalc-banner">🚫 <b>Calculator INACTIVE.</b> On the EOC this question is in the no-calculator section, so work it out by hand.</div>`}
      ${body}</div>`;
  };

  function answerArea(it, m, out, key, locked) {
    const dis = locked ? "disabled" : "";
    if (it.type === "MC") {
      return `<div class="rel-choices ${it.grid ? "grid" : ""}">${it.choices.map(c => `
        <div class="rel-choice ${m.sel === c.id ? "sel" : ""} ${out.has(c.id) ? "out" : ""} ${key === c.id ? "key" : ""} ${key && m.sel === c.id && key !== c.id ? "wrong" : ""}" data-ch="${c.id}">
          <button class="rel-pick" data-pick="${c.id}" ${dis}><span class="rel-let">${c.id}</span><span class="rel-body">${c.html}</span></button>
          ${locked ? "" : `<button class="rel-x" data-x="${c.id}" title="${out.has(c.id) ? "Bring back" : "Cross out"} choice ${c.id}">${out.has(c.id) ? "↺" : "⊘"}</button>`}
        </div>`).join("")}</div>
        ${locked ? "" : `<div class="tip">Tap a choice to pick it. Tap ⊘ to cross out a choice you've ruled out.</div>`}`;
    }
    if (it.type === "GR") {
      return `<div class="gr"><label>Your answer: <input class="num" data-gr value="${esc(m.gr || "")}" autocomplete="off" inputmode="decimal" ${dis}></label>
        ${key ? `<span class="grkey">Correct answer: <b>${esc(key[0].replace("-", "−"))}</b></span>` : `<span class="tip" style="margin:0">Numbers, −, . and / only, like on the EOC.</span>`}</div>`;
    }
    if (it.type === "DD") {
      const a = m.dd || {}, used = new Set(Object.values(a)), tile = id => it.dd.tiles.find(t => t.id === id);
      return `<div class="dd" style="grid-template-columns:repeat(${it.dd.zones.length},minmax(0,1fr))">${it.dd.zones.map(z => {
          const t = a[z.id] ? tile(a[z.id]) : null, ok = key ? key[z.id] === a[z.id] : null;
          return `<div class="ddcol"><div class="ddhead">${z.html}</div>
            <button class="ddzone ${t ? "full" : ""} ${ok === true ? "ok" : ok === false ? "bad" : ""}" data-zone="${z.id}" ${dis}>${t ? t.html : ""}</button>
            ${key && !ok ? `<div class="ddfix">✓ ${tile(key[z.id]).html}</div>` : ""}</div>`; }).join("")}</div>
        ${locked ? "" : `<div class="ddbank">${it.dd.tiles.filter(t => !used.has(t.id)).map(t => `<div class="ddtile" draggable="true" data-tile="${t.id}" role="button" tabindex="0">${t.html}</div>`).join("") || `<span class="tip" style="margin:0">All placed. Tap a box to take a tile back out.</span>`}</div>
        <div class="tip">Drag a blue tile into a yellow box, or tap a tile and then tap a box.</div>`}`;
    }
    if (it.type === "TD") {
      const a = m.td || {}, opt = (b, id) => it.td.lists[b].find(o => o.id === id);
      const boxes = Object.keys(it.td.lists);
      const line = it.td.template.replace(/\[\[(\w+)\]\]/g, (x, b) => {
        const o = a[b] ? opt(b, a[b]) : null, ok = key ? key[b] === a[b] : null;
        return `<span class="tdslot"><small>${boxes.indexOf(b) + 1}</small><button class="tdbox ${o ? "full" : ""} ${ok === true ? "ok" : ok === false ? "bad" : ""}" data-box="${b}" ${dis}>${o ? o.html : ""}</button></span>`;
      });
      return `<div class="tdline">${line}</div>
        ${key ? `<div class="ddfix">✓ Correct: ${boxes.map(b => opt(b, key[b]).html).join(" ")}</div>` : ""}
        ${locked ? "" : `<div class="tdlists">${boxes.map((b, i) => `<div class="tdlist"><b>${i + 1}</b>${it.td.lists[b].map(o => `
          <div class="tdopt ${a[b] === o.id ? "used" : ""}" draggable="true" data-box-of="${b}" data-opt="${o.id}" role="button" tabindex="0">${o.html}</div>`).join("")}</div>`).join("")}</div>
        <div class="tip">Drag one option from each numbered list into its matching box, or tap an option to place it.</div>`}`;
    }
    return "";
  }

  // Wire the tools. cb: { onCalc, onChange }
  E.wireReleased = function (root, n, scope, cb = {}) {
    if (typeof cb === "function") cb = { onCalc: cb };
    const box = root.querySelector(`.rel[data-rel="${n}"][data-scope="${scope}"]`) || root.querySelector(`.rel[data-rel="${n}"]`);
    if (!box) return;
    const it = E.relItem(n);
    const rerender = () => {
      const tmp = document.createElement("div"); tmp.innerHTML = E.renderReleased(n, OPTS[scope + n] || { scope });
      const nb = tmp.firstElementChild; box.replaceWith(nb); E.wireReleased(nb.parentElement, n, scope, cb);
      cb.onChange && cb.onChange();
    };
    const save = fn => { const m = E.relMarks.get(scope, n); fn(m); E.relMarks.set(scope, n, m); rerender(); };
    const c = box.querySelector("[data-calc]"); if (c && cb.onCalc) c.onclick = cb.onCalc;
    // multiple choice
    box.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => save(m => {
      const id = b.dataset.pick; m.sel = m.sel === id ? null : id; m.out = (m.out || []).filter(x => x !== id);
    }));
    box.querySelectorAll("[data-x]").forEach(b => b.onclick = () => save(m => {
      const id = b.dataset.x, o = new Set(m.out || []); o.has(id) ? o.delete(id) : o.add(id); m.out = [...o]; if (m.sel === id) m.sel = null;
    }));
    // gridded response
    const gr = box.querySelector("[data-gr]");
    if (gr) gr.oninput = () => { gr.value = gr.value.replace(/[^0-9.\-\/ −]/g, ""); const m = E.relMarks.get(scope, n); m.gr = gr.value.replace(/−/g, "-"); E.relMarks.set(scope, n, m); cb.onChange && cb.onChange(); };
    // drag and drop (DD)
    let picked = box.dataset.picked || null;
    const pick = (el, id) => { picked = picked === id ? null : id; box.querySelectorAll(".picked").forEach(x => x.classList.remove("picked")); if (picked) el.classList.add("picked"); };
    box.querySelectorAll("[data-tile]").forEach(t => {
      t.onclick = () => pick(t, t.dataset.tile);
      t.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); t.click(); } };
      t.ondragstart = e => e.dataTransfer.setData("text/plain", "tile:" + t.dataset.tile);
    });
    const placeDD = (zone, tile) => save(m => { const a = { ...(m.dd || {}) }; for (const k in a) if (a[k] === tile) delete a[k]; a[zone] = tile; m.dd = a; });
    box.querySelectorAll("[data-zone]").forEach(z => {
      z.onclick = () => { if (picked) return placeDD(z.dataset.zone, picked); save(m => { const a = { ...(m.dd || {}) }; delete a[z.dataset.zone]; m.dd = a; }); };
      z.ondragover = e => { e.preventDefault(); z.classList.add("over"); }; z.ondragleave = () => z.classList.remove("over");
      z.ondrop = e => { e.preventDefault(); const d = e.dataTransfer.getData("text/plain"); if (d.startsWith("tile:")) placeDD(z.dataset.zone, d.slice(5)); };
    });
    // targeted drop (TD): each list fills its own box
    const placeTD = (b, o) => save(m => { m.td = { ...(m.td || {}), [b]: o }; });
    box.querySelectorAll("[data-opt]").forEach(o => {
      o.onclick = () => placeTD(o.dataset.boxOf, o.dataset.opt);
      o.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); o.click(); } };
      o.ondragstart = e => e.dataTransfer.setData("text/plain", "opt:" + o.dataset.boxOf + ":" + o.dataset.opt);
    });
    box.querySelectorAll("[data-box]").forEach(bx => {
      bx.onclick = () => save(m => { const a = { ...(m.td || {}) }; delete a[bx.dataset.box]; m.td = a; });
      bx.ondragover = e => { e.preventDefault(); bx.classList.add("over"); }; bx.ondragleave = () => bx.classList.remove("over");
      bx.ondrop = e => { e.preventDefault(); const [k, b, o] = e.dataTransfer.getData("text/plain").split(":"); if (k === "opt" && b === bx.dataset.box) placeTD(b, o); else bx.classList.remove("over"); };
    });
  };
})();
