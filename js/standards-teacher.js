// Homework → Standards: how the class (and each student) is doing on each NC Math 1 standard.
// Measure: right on the first try (no wrong tries, no hints), out of finished homework questions. Same measure as Insights' topics.
// Uses data already on the dashboard (assignments' parts carry their standard; states hold each student's work).

function stdData() {
  const parts = {};        // part id -> { std, problem, label }
  const probs = {};        // std -> Set(problem ids) in the nightly homework
  for (const a of D().assignments) for (const p of a.parts || []) {
    if (!p.std) continue;
    parts[p.id] = { std: p.std, problem: p.problem, q: qLabel(p) };
    (probs[p.std] ||= new Set()).add(p.problem);
  }
  return { parts, probs };
}
const stdPct = (f, n) => n ? Math.round(100 * f / n) : null;
const stdColor = v => v == null ? "#C9D5DF" : v < 60 ? "var(--bad)" : v < 80 ? "var(--orange)" : "var(--good)";
const stdMeter = v => `<div class="row" style="gap:8px;flex-wrap:nowrap"><div class="meter" style="flex:1;min-width:80px"><i style="width:${v ?? 0}%;background:${stdColor(v)}"></i></div><b style="min-width:42px">${v == null ? "—" : v + "%"}</b></div>`;
const stdFew = n => n < EOCStd.FEW ? ` <span class="tag" title="Only ${n} homework question${n === 1 ? "" : "s"} on this standard, so read it as a hint, not a verdict">few questions</span>` : "";
const stdLabel = c => `<b>${esc(EOCStd.short(c))}</b> <span class="mutedtxt">${esc(EOCStd.name(c))}</span>`;

function renderStandards() {
  if (!D().assignments.length) { app.innerHTML = `<div class="card">No assignments yet.</div>`; return; }
  const { parts, probs } = stdData(), studs = students(), ids = new Set(studs.map(s => s.id));
  // per standard: class totals and per-student totals
  const T = {}, per = {};   // T[std] = {n, f}; per[std][sid] = {n, f}
  for (const st of D().states) {
    const pa = parts[st.p]; if (!pa || !st.done || !ids.has(st.s)) continue;
    const first = st.correct && !st.wrong && !st.hint ? 1 : 0;
    const t = T[pa.std] ||= { n: 0, f: 0 }; t.n++; t.f += first;
    const u = (per[pa.std] ||= {})[st.s] ||= { n: 0, f: 0 }; u.n++; u.f += first;
  }
  const order = Object.keys(EOCStd.NAMES), covered = order.filter(c => probs[c]), missing = order.filter(c => !probs[c]);
  if (!S.stdView) S.stdView = "class";
  if (!S.stdSort) S.stdSort = "std";
  const sname = id => { const s = D().students.find(x => x.id === id); return s ? `${s.first} ${s.last}` : "?"; };

  let body;
  if (S.stdView === "student") {
    const list = studs.slice().sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
    if (!list.find(s => s.id === S.stdStu)) S.stdStu = list.length ? list[0].id : null;
    const s = list.find(x => x.id === S.stdStu);
    if (!s) body = `<div class="card">No students in this class yet.</div>`;
    else {
      const rows = covered.map(c => { const u = (per[c] || {})[s.id] || { n: 0, f: 0 }, t = T[c] || { n: 0, f: 0 };
        return { c, n: u.n, v: stdPct(u.f, u.n), cls: stdPct(t.f, t.n), q: probs[c].size }; });
      const tried = rows.filter(r => r.n), ranked = tried.slice().sort((a, b) => a.v - b.v || b.n - a.n);
      const weak = ranked.filter(r => r.v < 80).slice(0, 3), strong = ranked.slice().reverse().filter(r => r.v >= 80).slice(0, 3);
      const all = tried.reduce((a, r) => ({ n: a.n + r.n, f: a.f + Math.round(r.v * r.n / 100) }), { n: 0, f: 0 });
      body = `
        <div class="card"><div class="row" style="justify-content:space-between">
          <div class="row"><span class="rlab">Student</span><select id="stdstu">${list.map(x => `<option value="${x.id}" ${x.id === s.id ? "selected" : ""}>${esc(x.last)}, ${esc(x.first)}</option>`).join("")}</select></div>
          <span class="mutedtxt">${tried.length} of ${covered.length} standards started · ${all.n ? stdPct(all.f, all.n) + "% right first try overall" : "no finished questions yet"}</span></div>
          ${tried.length ? `<div class="pcols" style="margin-top:12px">
            <div><h3 style="margin:0 0 6px">Needs work</h3>${weak.length ? weak.map(r => `<div style="display:flex;gap:10px;align-items:baseline;padding:5px 0;border-bottom:1px solid #EEF2F6"><span style="flex:1">${stdLabel(r.c)}${stdFew(r.q)}</span><b style="color:${stdColor(r.v)}">${r.v}%</b></div>`).join("") : `<p class="mutedtxt">Nothing under 80% yet.</p>`}</div>
            <div><h3 style="margin:0 0 6px">Strongest</h3>${strong.length ? strong.map(r => `<div style="display:flex;gap:10px;align-items:baseline;padding:5px 0;border-bottom:1px solid #EEF2F6"><span style="flex:1">${stdLabel(r.c)}${stdFew(r.q)}</span><b style="color:${stdColor(r.v)}">${r.v}%</b></div>`).join("") : `<p class="mutedtxt">Nothing at 80% or above yet.</p>`}</div></div>` : ""}
        </div>
        <div class="card scroll" style="padding:0"><table class="t">
          <tr><th>Standard</th><th class="c">Finished</th><th>Right first try</th><th class="c">Class</th></tr>
          ${stdRows(covered, c => { const r = rows.find(x => x.c === c);
            return `<td>${stdLabel(c)}${stdFew(r.q)}</td><td class="c">${r.n ? r.n : `<span class="mutedtxt">—</span>`}</td>
              <td style="min-width:200px">${r.n ? stdMeter(r.v) : `<span class="mutedtxt">Not started</span>`}</td><td class="c mutedtxt">${r.cls == null ? "—" : r.cls + "%"}</td>`; })}
        </table></div>`;
    }
  } else {
    const rows = covered.map(c => { const t = T[c] || { n: 0, f: 0 }, u = per[c] || {};
      const help = Object.entries(u).filter(([, x]) => stdPct(x.f, x.n) < 50).map(([sid, x]) => ({ id: +sid, v: stdPct(x.f, x.n), n: x.n })).sort((a, b) => a.v - b.v);
      return { c, n: t.n, v: stdPct(t.f, t.n), q: probs[c].size, help, who: Object.keys(u).length }; });
    const list = S.stdSort === "weak" ? rows.filter(r => r.n).sort((a, b) => a.v - b.v).concat(rows.filter(r => !r.n)).map(r => r.c) : covered;
    body = `
      <div class="card scroll" style="padding:0"><table class="t">
        <tr><th>Standard</th><th class="c">HW questions</th><th class="c">Answers finished</th><th>Right first try</th><th>Under 50% first try</th></tr>
        ${stdRows(list, c => { const r = rows.find(x => x.c === c);
          return `<td>${stdLabel(c)}${stdFew(r.q)}</td><td class="c">${r.q}</td><td class="c">${r.n || `<span class="mutedtxt">—</span>`}</td>
            <td style="min-width:200px">${r.n ? stdMeter(r.v) : `<span class="mutedtxt">No finished work yet</span>`}</td>
            <td>${r.help.length ? `<details><summary><span class="pgchip ${r.help.length > 2 ? "bad" : "warn"}">${r.help.length} of ${r.who}</span></summary>
              <div style="margin-top:6px">${r.help.map(h => `<button class="linkbtn2" data-stu="${h.id}" title="${h.n} finished on this standard">${esc(sname(h.id))} · ${h.v}%</button>`).join("<br>")}</div></details>`
              : r.n ? `<span class="good">✓ none</span>` : ""}</td>`; }, S.stdSort !== "weak")}
      </table></div>`;
  }

  app.innerHTML = `
    <div class="row" style="justify-content:space-between"><div><h1>Standards</h1>
      <p class="sub">Nightly homework by NC Math 1 standard: the share of finished questions students got <b>right on the first try</b> (no wrong tries, no hints).
        Standards with fewer than ${EOCStd.FEW} homework questions are marked <span class="tag">few questions</span>, so one question doesn't decide them.</p></div>
      <div class="row">${classPicker()}<button class="btn alt" id="rf">↻ Refresh</button></div></div>
    <div class="row" style="gap:8px;margin-bottom:12px">
      <button class="tmchip ${S.stdView === "class" ? "on" : ""}" data-sv="class">Whole class</button>
      <button class="tmchip ${S.stdView === "student" ? "on" : ""}" data-sv="student">One student</button>
      ${S.stdView === "class" ? `<span style="margin-left:auto" class="mutedtxt">Sort: <button class="linkbtn2 ${S.stdSort === "std" ? "on" : ""}" data-ss="std">by standard</button> · <button class="linkbtn2 ${S.stdSort === "weak" ? "on" : ""}" data-ss="weak">weakest first</button></span>` : ""}
    </div>
    ${body}
    ${missing.length ? `<details class="card"><summary><b>${missing.length} NC Math 1 standards have no nightly homework questions</b> <span class="mutedtxt">(worth covering in class before the EOC)</span></summary>
      <div style="margin-top:8px">${missing.map(c => `<div style="padding:3px 0">${stdLabel(c)}</div>`).join("")}</div></details>` : ""}`;
  document.getElementById("rf").onclick = refresh;
  wireClassPicker(renderStandards);
  app.querySelectorAll("[data-sv]").forEach(b => b.onclick = () => { S.stdView = b.dataset.sv; renderStandards(); });
  app.querySelectorAll("[data-ss]").forEach(b => b.onclick = () => { S.stdSort = b.dataset.ss; renderStandards(); });
  app.querySelectorAll("[data-stu]").forEach(b => b.onclick = () => { S.stdView = "student"; S.stdStu = +b.dataset.stu; renderStandards(); window.scrollTo(0, 0); });
  const ss = document.getElementById("stdstu"); if (ss) ss.onchange = () => { S.stdStu = +ss.value; renderStandards(); };
}

// table rows, with a domain header row (Algebra, Functions, ...) when listed in standard order
function stdRows(codes, cells, groups = true) {
  let last = "", out = "";
  for (const c of codes) {
    const d = EOCStd.domain(c);
    if (groups && d !== last) { out += `<tr><td colspan="6" style="background:#F3F7FA;font-weight:800;color:#1F6FA8;padding:6px 12px">${esc(EOCStd.DOMAIN[d] || d)}</td></tr>`; last = d; }
    out += `<tr>${cells(c)}</tr>`;
  }
  return out;
}
