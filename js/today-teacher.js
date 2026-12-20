// Teacher "Today" page: the landing page. One screen with what to know before class.
// Fall (EOC) version: class snapshot, last night's hardest questions, hardest so far, students who need you,
// weakest standards, and now/next with the EOC countdown. Class chips filter every card.
// Uses only what t_data already sends (no new SQL). Spring adds cool downs and weekly homework.

const TT_EOC = new Date("2027-01-14T07:15:00-05:00");
const ttYmd = d => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function renderToday() {
  const P = EOCProg, sm = stateMap(), now = new Date();
  const cls = D().classes.filter(c => c.active);
  if (!cls.length) { app.innerHTML = `<div class="card">Add a class on <b>⚙️ Setup → Classes & PINs</b> first.</div>`; return; }
  if (S.cls !== "all" && !cls.some(c => String(c.id) === String(S.cls))) S.cls = "all";
  const as = D().assignments;
  const stus = students();                       // active students in the chosen class (or all)
  const ids = new Set(stus.map(s => s.id));
  const rows = stus.map(s => { const n = nightsFor(s, sm); return { s, n, sum: P.summarize(n) }; });

  // nights: the one open now (due soonest), and the last one already due
  const open = as.filter(a => a.opens && new Date(a.opens) <= now && now <= new Date(a.due)).sort((a, b) => new Date(a.due) - new Date(b.due))[0];
  const last = as.filter(a => a.due && new Date(a.due) < now).sort((a, b) => new Date(b.due) - new Date(a.due))[0];
  const next = open || as.filter(a => a.opens && new Date(a.opens) > now).sort((a, b) => new Date(a.opens) - new Date(b.opens))[0];

  // per-question first-try stats for a set of parts, limited to the chosen students
  const qstats = parts => parts.map(p => {
    const sts = D().states.filter(x => x.p === p.id && ids.has(x.s) && (x.done || x.wrong > 0 || x.hint > 0));
    const first = sts.filter(x => x.correct && x.wrong === 0 && x.hint === 0).length;
    return { p, n: sts.length, first, pct: sts.length ? Math.round(100 * first / sts.length) : null, wrong: sts.length ? sts.reduce((t, x) => t + x.wrong, 0) / sts.length : 0 };
  });
  const titleOf = setId => (as.find(a => a.set_ids.includes(setId)) || {}).title || setTitle(setId);
  const lastQs = last ? qstats(last.parts).filter(r => r.n >= 3).sort((a, b) => a.pct - b.pct).slice(0, 3) : [];
  const allQs = qstats(as.filter(a => a.opens && new Date(a.opens) <= now).flatMap(a => a.parts)).filter(r => r.n >= 5).sort((a, b) => a.pct - b.pct).slice(0, 3);

  // standards: first try across everything started
  const stdm = {};
  for (const a of as) for (const p of a.parts) {
    if (!p.std) continue;
    for (const x of D().states) if (x.p === p.id && ids.has(x.s) && x.done) { const t = stdm[p.std] ||= { n: 0, first: 0 }; t.n++; if (x.correct && !x.wrong && !x.hint) t.first++; }
  }
  const stds = Object.entries(stdm).filter(([, t]) => t.n >= 8).map(([k, t]) => ({ k, pct: Math.round(100 * t.first / t.n), n: t.n })).sort((a, b) => a.pct - b.pct).slice(0, 3);

  // students who need you
  const lastAt = {}; for (const x of D().states) if (x.at && ids.has(x.s) && (!lastAt[x.s] || x.at > lastAt[x.s])) lastAt[x.s] = x.at;
  const schoolDays = new Set(as.flatMap(a => [a.opens, a.due].filter(Boolean).map(ttYmd)));
  const daysSince = iso => [...schoolDays].filter(k => k > ttYmd(iso) && k <= ttYmd(now)).length;   // school days since
  const anyOpenSoFar = as.some(a => a.opens && new Date(a.opens) <= now);
  const need = [];
  for (const r of rows) {
    const why = [];
    if (r.sum.missing.length >= 2) why.push({ w: 3, t: `${r.sum.missing.length} nights behind` });
    const la = lastAt[r.s.id];
    if (anyOpenSoFar && (!la ? true : daysSince(la) >= 5)) why.push({ w: 2, t: la ? `No homework since ${ttFmtD(la)}` : "Hasn't started any homework" });
    // first-try drop: earlier nights vs the last 3 nights due
    const due = as.filter(a => a.due && new Date(a.due) < now);
    if (due.length >= 5) {
      const rate = list => { let n = 0, f = 0; for (const a of list) for (const p of a.parts) { const x = sm[r.s.id + "|" + p.id]; if (x && x.done) { n++; if (x.correct && !x.wrong && !x.hint) f++; } } return n >= 6 ? f / n : null; };
      const early = rate(due.slice(0, -3)), late = rate(due.slice(-3));
      if (early != null && late != null && early - late >= 0.3) why.push({ w: 1, t: `First try dropped ${Math.round(100 * early)}% → ${Math.round(100 * late)}%` });
    }
    if (why.length) need.push({ r, why: why.sort((a, b) => b.w - a.w), w: Math.max(...why.map(x => x.w)) + why.length / 10 });
  }
  need.sort((a, b) => b.w - a.w || b.r.sum.missing.length - a.r.sum.missing.length || a.r.s.last.localeCompare(b.r.s.last));
  const needShown = S.ttAll ? need : need.slice(0, 5);

  // class snapshot (every active class, or only the chosen one)
  const snapCls = S.cls === "all" ? cls : cls.filter(c => String(c.id) === String(S.cls));
  const snap = snapCls.map(c => {
    const rs = rows.filter(r => r.s.class_id === c.id);
    const nightDone = (a, done) => a ? rs.filter(r => { const n = r.n.find(x => x.id === a.id); return n && (done ? n.raw >= P.DONE_AT : n.started); }).length : null;
    const avgs = rs.map(r => r.sum.avg).filter(v => v != null);
    return { c, n: rs.length, openStarted: nightDone(open, false), lastDone: nightDone(last, true), behind: rs.filter(r => r.sum.missing.length >= 2).length,
             avg: avgs.length ? Math.round(avgs.reduce((t, v) => t + v, 0) / avgs.length) : null };
  });

  // countdown
  const ms = TT_EOC - now, dLeft = Math.max(0, Math.floor(ms / 864e5)), hLeft = Math.max(0, Math.floor(ms / 36e5) % 24);
  const schoolLeft = [...schoolDays].filter(k => k >= ttYmd(now) && k < ttYmd(TT_EOC)).length;
  const hr = now.getHours(), first = (D().me.name || "").trim();   // the name as the teacher entered it ("Mr. Crouch")
  const bar = (v, of, color) => `<span class="ttbar"><i style="width:${of ? Math.round(100 * v / of) : 0}%;${color ? `background:${color}` : ""}"></i></span>`;
  const pctCls = p => p == null ? "" : p < 50 ? "lo" : p < 75 ? "mid" : "hi";

  app.innerHTML = `
    <div class="tthead"><div><div class="mutedtxt" style="font-weight:600">${now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" })}</div>
      <h1 style="margin:2px 0 0">${hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening"}${first ? ", " + esc(first) : ""}</h1></div>
      <div class="ttchips" role="group" aria-label="Filter by class">
        <button type="button" data-cls="all" aria-pressed="${S.cls === "all"}">All classes</button>
        ${cls.map(c => `<button type="button" data-cls="${c.id}" aria-pressed="${String(S.cls) === String(c.id)}">${esc(c.name)}</button>`).join("")}</div></div>

    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Class snapshot</h2>
        <span class="mutedtxt">${open ? `${esc(open.title)} is due ${fmtDT(open.due)}` : next ? `${esc(next.title)} opens ${fmtDT(next.opens)}` : ""}</span></div>
      <div class="scroll" style="margin-top:10px"><table class="t">
        <tr><th>Class</th><th class="c">Students</th>${open ? `<th>${esc(open.title)} started</th>` : ""}${last ? `<th>${esc(last.title)} done (${P.DONE_AT}+)</th>` : ""}<th class="c">Behind 2+ nights</th><th class="c">Average</th><th></th></tr>
        ${snap.map(x => `<tr><td><b>${esc(x.c.name)}</b></td><td class="c">${x.n}</td>
          ${open ? `<td><span class="row" style="gap:8px;flex-wrap:nowrap">${bar(x.openStarted, x.n)}${x.openStarted} of ${x.n}</span></td>` : ""}
          ${last ? `<td><span class="row" style="gap:8px;flex-wrap:nowrap">${bar(x.lastDone, x.n)}${x.lastDone} of ${x.n}</span></td>` : ""}
          <td class="c">${x.behind ? `<span class="pgchip ${x.behind > 2 ? "bad" : "warn"}">${x.behind}</span>` : `<span class="good">0</span>`}</td>
          <td class="c"><b>${x.avg ?? "—"}</b></td><td><a href="#" data-prog="${x.c.id}">Progress</a></td></tr>`).join("")}
      </table></div></div>

    <div class="ttgrid">
      <div class="ttcol">
        <div class="card ttfocus"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${last ? `Last night: ${esc(last.title)}` : "Last night"}</h2>
            ${last ? `<a href="#" data-ins="${esc(last.id)}">Question by question</a>` : ""}</div>
          ${!last ? `<p class="mutedtxt">No homework has been due yet.</p>` : lastQs.length ? `<p class="mutedtxt" style="margin:4px 0 10px">The questions your ${S.cls === "all" ? "students" : "class"} missed most on the first try.</p>
            ${lastQs.map(q => `<div class="ttq"><div><b>${esc(qLabel(q.p))}</b> <span class="mutedtxt">· ${esc(EOC.topicName(q.p.topic))}</span>
                <div class="mutedtxt" style="font-size:.88rem">${q.n} students tried · ${q.wrong.toFixed(1)} wrong tries on average</div></div>
              <b class="ttpct ${pctCls(q.pct)}">${q.pct}%<small>first try</small></b></div>`).join("")}
            <div class="row" style="margin-top:12px"><button class="btn" data-goto="warmups">☀️ Start a Warm-Up on these</button><button class="btn alt" data-ins="${esc(last.id)}">See every question</button></div>`
          : `<p class="mutedtxt">Not enough students have worked on it yet.</p>`}</div>

        <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Hardest questions so far</h2><span class="mutedtxt">First try, every night</span></div>
          ${allQs.length ? allQs.map(q => `<div class="ttq"><div><b>${esc(qLabel(q.p))}</b> <span class="mutedtxt">· ${esc(titleOf(q.p.set))} · ${esc(EOC.topicName(q.p.topic))}</span>
              <div class="mutedtxt" style="font-size:.88rem">${q.n} students tried</div></div><b class="ttpct ${pctCls(q.pct)}">${q.pct}%<small>first try</small></b></div>`).join("")
            : `<p class="mutedtxt">Shows up once a few students have worked on each night.</p>`}</div>
      </div>

      <div class="ttcol ttside">
        <div class="card"><h2 style="margin:0">Students who need you</h2>
          <p class="mutedtxt" style="margin:4px 0 8px;font-size:.88rem">Two or more nights behind, no homework in 5+ school days, or first-try accuracy down sharply.</p>
          ${need.length ? needShown.map(x => `<div class="ttstu"><div class="row" style="justify-content:space-between;gap:6px"><b>${esc(x.r.s.first)} ${esc(x.r.s.last)}</b>${S.cls === "all" ? `<span class="mutedtxt" style="font-size:.82rem">${esc(className(x.r.s.class_id))}</span>` : ""}</div>
              ${x.why.map(w => `<div class="ttwhy">${esc(w.t)}</div>`).join("")}
              <div class="row" style="gap:12px;margin-top:2px;font-size:.9rem"><a href="#" data-work="${x.r.s.id}" data-a="${esc((x.r.sum.missing[0] || x.r.n.find(n => n.status !== "upcoming") || {}).id || "")}">View work</a><a href="#" data-fam="${x.r.s.class_id}">Family email</a></div></div>`).join("")
            + (need.length > 5 ? `<a href="#" id="ttall" style="display:inline-block;margin-top:8px">${S.ttAll ? "Show fewer" : `See all ${need.length}`}</a>` : "")
            : `<p class="good" style="margin:6px 0 0">Nobody flagged right now.</p>`}</div>

        <div class="card"><h2 style="margin:0">Weakest standards</h2>
          <p class="mutedtxt" style="margin:4px 0 10px;font-size:.88rem">First try on homework so far.</p>
          ${stds.length ? stds.map(s => `<div style="margin-bottom:10px"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:nowrap">
              <span><b>${esc(s.k.replace("NC.M1.", ""))}</b> ${esc((window.EOCStd && EOCStd.NAMES[s.k]) || "")}</span><b class="ttpct ${pctCls(s.pct)}" style="font-size:1rem">${s.pct}%</b></div>
              ${bar(s.pct, 100, s.pct < 50 ? "var(--bad)" : s.pct < 75 ? "var(--orange)" : "var(--good)")}</div>`).join("") + `<a href="#" data-goto="standards">Open Standards</a>`
            : `<p class="mutedtxt">Shows up once students have finished some homework.</p>`}</div>

        <div class="card"><h2 style="margin:0">Now and next</h2>
          <div class="ttnext">
            ${ms > 0 ? `<div class="ttcd"><b>${dLeft}</b><span>day${dLeft === 1 ? "" : "s"} ${hLeft} hr until the Math 1 EOC<br><small>Thu, Jan 14 at 7:15 AM · ${schoolLeft} school day${schoolLeft === 1 ? "" : "s"} of review left</small></span></div>`
                     : `<div class="ttcd"><span>Math 1 EOC day. Good luck, Wolves!</span></div>`}
            ${open ? `<div class="row" style="gap:10px;flex-wrap:nowrap"><span class="ttdate">${ttMd(open.due)}</span><span style="flex:1">${esc(open.title)} due · ${ttFmtT(open.due)}</span></div>` : ""}
            ${next && next !== open ? `<div class="row" style="gap:10px;flex-wrap:nowrap"><span class="ttdate">${ttMd(next.opens)}</span><span style="flex:1">${esc(next.title)} opens</span></div>` : ""}
            <div class="row" style="gap:12px"><a href="#" data-goto="warmups">☀️ Warm-Ups</a><a href="#" data-goto="review">🎡 In-Class Review</a>${S.testsOn ? `<a href="#" data-goto="tmlive">📋 Tests</a>` : ""}</div>
          </div></div>
      </div>
    </div>`;

  app.querySelectorAll("[data-cls]").forEach(b => b.onclick = () => { S.cls = b.dataset.cls; ss.set("eoc_tcls", S.cls); S.ttAll = false; renderToday(); });
  app.querySelectorAll("[data-prog]").forEach(a => a.onclick = e => { e.preventDefault(); S.cls = a.dataset.prog; ss.set("eoc_tcls", S.cls); goTab("progress"); });
  app.querySelectorAll("[data-ins]").forEach(a => a.onclick = e => { e.preventDefault(); S.insightA = a.dataset.ins; goTab("insights"); });
  app.querySelectorAll("[data-goto]").forEach(a => a.onclick = e => { e.preventDefault(); goTab(a.dataset.goto); });
  app.querySelectorAll("[data-fam]").forEach(a => a.onclick = e => { e.preventDefault(); S.cls = a.dataset.fam; ss.set("eoc_tcls", S.cls); goTab("family"); });
  app.querySelectorAll("[data-work]").forEach(a => a.onclick = e => { e.preventDefault(); if (a.dataset.a) detail(+a.dataset.work, a.dataset.a); else goTab("progress"); });
  const all = document.getElementById("ttall"); if (all) all.onclick = e => { e.preventDefault(); S.ttAll = !S.ttAll; renderToday(); };
}
function ttFmtD(iso) { return new Date(iso).toLocaleDateString("en-US", { month: "numeric", day: "numeric", timeZone: "America/New_York" }); }
function ttMd(iso) { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }); }
function ttFmtT(iso) { return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }); }
