// Shows one NC released-form item (stem + answer choices) with highlight / eliminate tools.
// Used by the student In-Class Review tab and the teacher's presenter view.
(function () {
  const E = window.EOC;
  E.DESMOS_NC = "https://www.desmos.com/testing/northcarolina/graphing";
  E.relItem = n => (window.EOC_RELEASED || []).find(i => i.n === +n);
  const TYPES = { MC: "Multiple choice", GR: "Gridded response", DD: "Drag and drop", TD: "Targeted drop" };

  function marksKey(scope, n) { return `eoc_marks_${scope}_${n}`; }
  E.relMarks = {
    get(scope, n) { try { return JSON.parse(E.store.get(marksKey(scope, n)) || "{}"); } catch (e) { return {}; } },
    set(scope, n, m) { E.store.set(marksKey(scope, n), JSON.stringify(m)); },
    clear(scope, n) { E.store.del(marksKey(scope, n)); },
  };

  // opts: { scope, zoom, keyLetter, showCalcButton, extraHead }
  E.renderReleased = function (n, opts = {}) {
    const it = E.relItem(n);
    if (!it) return `<div class="err">Question ${n} isn't available.</div>`;
    const z = opts.zoom || 1, m = E.relMarks.get(opts.scope || "s", n);
    const out = new Set(m.out || []);
    const img = (src, w, h, alt) => `<img src="${src}" alt="${alt}" width="${Math.round(w / 2)}" height="${Math.round(h / 2)}" style="width:min(100%,${Math.round(w / 2 * z)}px)" draggable="false">`;
    return `<div class="rel" data-rel="${it.n}">
      <div class="rel-h"><span class="rel-num">Question ${it.n}</span>
        <span class="chip ${it.calc ? "calc" : "nocalc"}">${it.calc ? "📈 Calculator active" : "🚫 Calculator inactive"}</span>
        <span class="chip closed">${TYPES[it.type] || it.type}</span>${opts.extraHead || ""}</div>
      ${it.calc ? (opts.showCalcButton === false ? "" : `<button class="desmos" data-calc>📈 Open Desmos (NC test version)</button>`)
                : `<div class="nocalc-banner">🚫 <b>Calculator INACTIVE.</b> On the EOC this question is in the no-calculator section, so work it out by hand.</div>`}
      <div class="rel-stem">${img(it.stem[0], it.stem[1], it.stem[2], "Question " + it.n)}</div>
      ${it.choices.length ? `<div class="rel-choices ${it.grid ? "grid" : ""}">${it.choices.map(([id, src, w, h]) => `
        <div class="rel-choice ${m.sel === id ? "sel" : ""} ${out.has(id) ? "out" : ""} ${opts.keyLetter === id ? "key" : ""}" data-ch="${id}">
          <button class="rel-pick" data-pick="${id}" title="Highlight choice ${id}">${img(src, w, h, "Choice " + id)}</button>
          <button class="rel-x" data-x="${id}" title="${out.has(id) ? "Bring back" : "Eliminate"} choice ${id}">${out.has(id) ? "↺" : "⊘"}</button>
        </div>`).join("")}</div>
        <div class="tip">Tap a choice to highlight it. Tap ⊘ to cross out a choice you've ruled out.</div>` : ""}
    </div>`;
  };

  // Wire highlight / eliminate. onCalc opens the calculator.
  E.wireReleased = function (root, n, scope, onCalc) {
    const box = root.querySelector(`[data-rel="${n}"]`); if (!box) return;
    const save = fn => { const m = E.relMarks.get(scope, n); fn(m); E.relMarks.set(scope, n, m); paint(); };
    function paint() {
      const m = E.relMarks.get(scope, n), out = new Set(m.out || []);
      box.querySelectorAll("[data-ch]").forEach(el => {
        const id = el.dataset.ch;
        el.classList.toggle("sel", m.sel === id); el.classList.toggle("out", out.has(id));
        const x = el.querySelector("[data-x]"); x.textContent = out.has(id) ? "↺" : "⊘"; x.title = (out.has(id) ? "Bring back" : "Eliminate") + " choice " + id;
      });
    }
    box.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => save(m => {
      const id = b.dataset.pick; m.sel = m.sel === id ? null : id; m.out = (m.out || []).filter(x => x !== id);
    }));
    box.querySelectorAll("[data-x]").forEach(b => b.onclick = () => save(m => {
      const id = b.dataset.x, o = new Set(m.out || []); o.has(id) ? o.delete(id) : o.add(id); m.out = [...o]; if (m.sel === id) m.sel = null;
    }));
    const c = box.querySelector("[data-calc]"); if (c && onCalc) c.onclick = onCalc;
  };
})();
