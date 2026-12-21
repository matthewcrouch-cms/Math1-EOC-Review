// ---------------- TESTS (Test mode: secure quizzes & tests) ----------------
// Ported from the AP Stats platform. Students take tests on test.html; this is the teacher side.
// Sub-tabs: tmlive · tmresults · tmgrade · tmquestions · tmsettings (see groups() in teacher.html).
// Class ids are kept as strings here ("all" = every class); the test student has no class ("").
const tmAlert = (m, good) => toast(m, good);
const tmCls = id => id === "" || id == null ? "no class" : className(+id);
const tmNorm = list => { list.forEach(t => t.windows.forEach(w => w.section = String(w.section))); return list; };
const tmNormR = d => { d.attempts.forEach(a => a.section = a.section == null ? "" : String(a.section)); return d; };
// A numeric question's key, as text ("12" or "12 or -3", with ± tolerance)
const tmNumKey = q => { const a = q.answer || {}, v = Array.isArray(a.v) ? a.v : [a.v]; return v.map(x => fmtN(x)).join(" or ") + (+a.tol ? ` (± ${+a.tol})` : ""); };
// Did this student get this auto-graded question right? (numeric is graded on the server)
const tmRight = (a, q) => q.kind === "mc" ? a.answers[q.id] === (q.answer || {}).id : q.kind === "numeric" ? !!(a.correct || {})[q.id] : false;
function leaveTestsTab() { clearInterval(S.tmTimer); }
// Question text for a one-line summary: no pictures, x<sup>2</sup> → x², entities decoded
const tmPlain = h => { const d = document.createElement("div");
  d.innerHTML = String(h || "").replace(/<svg[\s\S]*?<\/svg>/gi, " ").replace(/<img[^>]*>/gi, " ").replace(/<sup>2<\/sup>/gi, "²").replace(/<sup>3<\/sup>/gi, "³");
  return d.textContent.replace(/\s+/g, " ").trim(); };
async function renderTests() {
  if (!S.tm) app.innerHTML = `<h1>Tests</h1><div class="card mutedtxt">Loading…</div>`;
  { try { S.tm = tmNorm(await rpc("tm_teacher_tests", { p_token: S.tok })); }
    catch (e) { app.innerHTML = `<h1>Tests</h1><div class="card"><b>Tests aren't set up yet.</b> <span class="mutedtxt">${esc(e.message)}</span></div>`; return; } }
  if (!S.tm.length) { app.innerHTML = `<h1>Tests</h1><div class="card mutedtxt">No tests yet.</div>`; return; }
  if (S.tmGrid !== false) return tmGridPage();          // unit tiles first; picking a test opens it
  if (!S.tmT) try { S.tmT = localStorage.getItem("eoc_tmT"); } catch (e) {}
  const t = S.tm.find(x => x.id === S.tmT) || S.tm.find(x => !/^PRACTICE/.test(x.title)) || S.tm[0]; S.tmT = t.id;
  S.tmSub = S.tab.slice(2);
    if (!S.tmSec || (S.tmSec !== "all" && !t.windows.some(w => w.section === S.tmSec))) S.tmSec = (t.windows.find(w => w.is_open) || t.windows[0] || {}).section;
  app.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><a href="#" id="tmback" style="font-weight:700">← All tests</a>
      ${(() => { const m = tmMeta(t), pair = m.unit && m.kind !== "other" ? tmPick(m.term, m.unit, m.kind === "test" ? "retest" : "test") : null;
        return pair ? `<a href="#" id="tmpair" data-id="${esc(pair.id)}" style="font-weight:700">Switch to the ${m.kind === "test" ? "retest" : "unit test"} →</a>` : ""; })()}</div>
    <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:12px"><div><h1 style="margin-bottom:2px">${esc(t.title)}</h1>
      <span class="mutedtxt">${t.frq ? `${t.questions - t.frq} multiple choice + ${t.frq} free-response parts` : `${t.questions} questions`}${t.removed ? ` (${t.removed} removed)` : ""} · ${fmtN(t.possible)} points · ${t.minutes} min${t.allow_back ? "" : " · no going back"}${tmCalcNote(t)}
        <span title="Students take tests on the 📋 Tests tab of the student site (…/test.html) in full screen. Leaving full screen or switching tabs pauses their test until you unlock it. Scores stay hidden until you release them." style="cursor:help"> · ⓘ how it works</span></span></div>
      <div class="row" style="gap:6px">${(t.versions || []).length > 1 ? `<select id="tmprevv" aria-label="Version to try" style="width:auto">${t.versions.map(v => `<option value="${esc(v)}" ${S.tmPrevV === v ? "selected" : ""}>Version ${esc(v)}${v === "B" ? " (scaffolded)" : ""}</option>`).join("")}</select>` : ""}
        <button class="btn alt" id="tmprev">👁 Try it as your test student</button></div></div>
    <div id="tmbody"></div>`;
  document.getElementById("tmback").onclick = e => { e.preventDefault(); clearInterval(S.tmTimer); S.tmGrid = true; renderTests(); };
  const pr = document.getElementById("tmpair");
  if (pr) pr.onclick = e => { e.preventDefault(); clearInterval(S.tmTimer); S.tmT = pr.dataset.id; try { localStorage.setItem("eoc_tmT", S.tmT); } catch (x) {} S.tmSec = null; renderTests(); };
  document.getElementById("tmprev").onclick = async () => {
    try { const r = await rpc("t_preview", { p_token: S.tok, p_reset: false });
      const pv = document.getElementById("tmprevv");
      if (pv) { S.tmPrevV = pv.value; const sid = await rpc("tm_teacher_test_student", { p_token: S.tok });
        if (sid) await rpc("tm_teacher_assign", { p_token: S.tok, p_test: t.id, p_student: sid, p_version: pv.value }); }
      localStorage.setItem("eoc_token", r.token); window.open("test.html", "_blank");
      if (pv) tmAlert(`Opened Version ${pv.value}. If your test student already started this test, click Reset on their row (Live tab) to switch versions.`, true); }
    catch (e) { tmAlert(e.message); } };
  return ({ live: tmLive, results: tmResults, grade: tmGrade, questions: tmQuestions, settings: tmSettings })[S.tmSub](t);
}
const fmtN = x => (Math.round(Number(x) * 100) / 100).toString();

// ---- Unit tiles: one per unit (1-8), unit test and retest side by side; live tests pinned on top
const TM_UNITS = ["One-Variable Statistics", "Linear Equations & Inequalities", "Linear Graphs & Systems", "Two-Variable Statistics",
                  "Functions", "Exponential Functions", "Introduction to Quadratic Functions", "Quadratic Equations"];
// unit / type / semester: saved on the test (tests-units.sql); until then read from the title
function tmMeta(t) {
  const u = t.unit ?? (+((t.title.match(/unit\s*(\d+)/i) || [])[1]) || null);
  const kind = t.kind || (/practice|demo|fake/i.test(t.title) ? "other" : /re-?test/i.test(t.title) ? "retest" : u ? "test" : "other");
  const term = t.term || (t.created_at && new Date(t.created_at) >= new Date("2027-01-20") ? "Spring 2027" : "Fall 2026");
  return { unit: kind === "other" ? null : u, kind, term };
}
// the test in this slot (newest first, since tm_teacher_tests is newest first)
const tmPick = (term, unit, kind) => S.tm.find(t => { const m = tmMeta(t); return m.term === term && m.unit === unit && m.kind === kind; });
function tmGridPage() {
  document.getElementById("subnav").hidden = true;
  const terms = [...new Set(S.tm.map(t => tmMeta(t).term))].sort((a, b) => (+a.slice(-4) - +b.slice(-4)) || (a < b ? 1 : -1));
  if (!S.tmTerm || !terms.includes(S.tmTerm)) S.tmTerm = terms[terms.length - 1];
  const inTerm = S.tm.filter(t => tmMeta(t).term === S.tmTerm);
  const slotIds = new Set(), live = [];
  for (const t of inTerm) for (const w of t.windows) if (w.is_open) live.push({ t, w });
  const sub = t => t.windows.reduce((n, w) => n + w.submitted, 0);
  const btn = (t, label) => {
    if (!t) return `<button type="button" class="tmslot none" disabled><b>${label}</b><span>Not on the site yet</span></button>`;
    slotIds.add(t.id);
    const isLive = t.windows.some(w => w.is_open), tg = +t.to_grade || 0, n = sub(t), of = t.windows.reduce((k, w) => k + w.students, 0);
    const st = isLive ? `<span class="lv">● Live now</span>` : tg ? `<span class="tg">${n} submitted · ${tg} to grade</span>` : `<span>${n ? `${n}${of ? ` / ${of}` : ""} submitted` : "Not given yet"}</span>`;
    return `<button type="button" class="tmslot ${isLive ? "live" : tg ? "grade" : ""}" data-open="${esc(t.id)}" title="${esc(t.title)}"><b>${label}</b>${st}</button>`;
  };
  const tiles = TM_UNITS.map((name, i) => {
    const u = i + 1, a = tmPick(S.tmTerm, u, "test"), b = tmPick(S.tmTerm, u, "retest");
    const hot = [a, b].some(t => t && t.windows.some(w => w.is_open)), tg = [a, b].reduce((n, t) => n + (t ? +t.to_grade || 0 : 0), 0);
    return `<article class="tmtile ${hot ? "hot" : ""}"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px">
        <div><div class="tmu">UNIT ${u}</div><h2>${esc(name)}</h2></div>${tg ? `<span class="tmbadge">${tg} to grade</span>` : ""}</div>
      <div class="tmslots">${btn(a, "Unit test")}${btn(b, "Retest")}</div></article>`;
  }).join("");
  const others = inTerm.filter(t => !slotIds.has(t.id));
  app.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:flex-end;margin-bottom:12px"><div><h1 style="margin:0">Tests</h1>
      <div class="mutedtxt">Pick a unit, then the unit test or the retest.</div></div>
      ${terms.length > 1 ? `<div class="row" style="gap:8px"><span class="mutedtxt" style="font-weight:600">Semester:</span>${terms.map(x => `<button type="button" class="tmterm" data-term="${esc(x)}" aria-pressed="${x === S.tmTerm}">${esc(x)}</button>`).join("")}</div>` : ""}</div>
    ${live.length ? `<div class="tmlivebar">${live.map(({ t, w }) => `<div class="row" style="gap:14px;flex-wrap:wrap"><span class="tmlivepill">LIVE NOW</span>
        <span style="flex:1 1 280px;min-width:0"><b style="font-size:1.1rem">${esc(t.title)}</b> · ${esc(w.label)} · ${w.started} of ${w.students} started, ${w.submitted} submitted</span>
        <button class="btn alt" data-open="${esc(t.id)}" data-sec="${esc(w.section)}">Open Live view</button></div>`).join("")}</div>` : ""}
    <div class="tmgrid">${tiles}</div>
    ${others.length ? `<div class="card" style="margin-top:16px"><h2 style="margin:0 0 10px;font-size:1.05rem">Other tests</h2><div class="row" style="gap:10px">
      ${others.map(t => `<button type="button" class="btn alt" data-open="${esc(t.id)}">${esc(t.title)}${t.windows.some(w => w.is_open) ? " · 🟢 live" : ""}</button>`).join("")}</div>
      <p class="mutedtxt" style="margin:10px 0 0">Practice and demo tests, extra copies, and anything without a unit. Give a test a unit and type on its Settings tab to put it on a tile.</p></div>` : ""}`;
  app.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
    S.tmT = b.dataset.open; try { localStorage.setItem("eoc_tmT", S.tmT); } catch (e) {}
    S.tmSec = b.dataset.sec || null; S.tmGrid = false;
    goTab(b.dataset.sec ? "tmlive" : (/^tm/.test(S.tab) ? S.tab : "tmlive"));
  });
  app.querySelectorAll("[data-term]").forEach(b => b.onclick = () => { S.tmTerm = b.dataset.term; tmGridPage(); });
}
async function tmReloadTests() { try { S.tm = tmNorm(await rpc("tm_teacher_tests", { p_token: S.tok })); } catch (e) { tmAlert(e.message); } }
async function tmWin(t, sec, action, value) {
  try { await rpc("tm_teacher_window", { p_token: S.tok, p_test: t.id, p_class: +sec, p_action: action, p_value: value ?? null }); await tmReloadTests(); renderTests(); }
  catch (e) { tmAlert(e.message); }
}

// ---- Live: open/close a class, unlock code, and every student's status
function tmLive(t) {
  const w = t.windows.find(x => x.section === S.tmSec) || {};
  document.getElementById("tmbody").innerHTML = `
    <div class="card rtools"><div class="rrow" style="margin-top:0"><span class="rlab">Class</span><div class="chips">
      ${t.windows.map(x => `<button class="tmchip ${x.section === S.tmSec ? "on" : ""}" data-tsec="${esc(x.section)}">${esc(x.label)} ${x.is_open ? "🟢" : ""} <span>${x.submitted}/${x.students}</span></button>`).join("")}
      <button class="tmchip ${S.tmSec === "all" ? "on" : ""}" data-tsec="all">All classes</button></div></div></div>
    ${S.tmSec === "all" ? "" : `<div class="card"><div class="tmc">
      ${w.is_open ? `<span class="tmst act" style="font-size:.95rem">🟢 Open for ${esc(w.label)}</span><button class="btn alt" data-w="close">Close (no new starts)</button>
          <button class="btn warn" data-w="end_all">End test &amp; submit everyone</button>`
        : `<span class="tmst ns" style="font-size:.95rem">Closed for ${esc(w.label)}</span><button class="btn" data-w="open">▶ Open test for ${esc(w.label)}</button>`}
      <span style="margin-left:auto" class="mutedtxt">Room code</span><span class="tmcode">${esc(w.code || "----")}</span><button class="btn alt sm" data-w="new_code" title="Make a new Room code (the Separate setting code doesn't change)">↻</button><span id="tmsepbox" class="row" style="gap:8px"></span>
      ${(t.versions || []).length > 1 ? `<label class="mutedtxt">Questions <select id="tmver">
        ${t.versions.map(v => `<option value="${esc(v)}" ${w.version === v ? "selected" : ""}>Version ${esc(v)} for everyone</option>`).join("")}
        <option value="mix" ${w.version === "mix" ? "selected" : ""}>Mixed A/B (random per question)</option></select></label>` : ""}
      <label class="mutedtxt">Minutes <input type="number" id="tmmin" min="1" max="300" value="${w.minutes || ""}" placeholder="${t.minutes}" style="width:70px"></label>
    </div><p class="mutedtxt" style="margin:8px 0 0">Students in ${esc(w.label)} see the test once it's open. When a student's test pauses, click <b>Unlock</b> below, or walk over and type the unlock code on their screen. Students testing somewhere else? Click <b>🏫 separate</b> next to their name to move them to the <b>Separate setting</b> group: that group has its own code, so you can give it to their proctor and make a new Room code anytime without changing it. They stay in the group for future tests.${(t.versions || []).length > 1 ? ` <b>Version:</b> click the A/B button on a student's row before they start to give them a different version (B = scaffolded). Their pick overrides the class setting.` : ""}</p></div>`}
    <div class="card" style="padding:0"><div class="row" style="justify-content:space-between;padding:12px 16px"><b id="tmcount">Loading…</b><span class="row" style="gap:10px"><span class="mutedtxt" id="tmupd"></span>${tmAlertsBtn(t)}</span></div>
      <div style="overflow:auto"><table class="t" id="tmtable"></table></div></div>`;
  app.querySelectorAll("[data-tsec]").forEach(b => b.onclick = () => { S.tmSec = b.dataset.tsec; renderTests(); });
  app.querySelectorAll("[data-w]").forEach(b => b.onclick = () => {
    if (b.dataset.w === "end_all" && !confirm(`End the test for ${w.label}? Everyone still working is submitted right now.`)) return;
    tmWin(t, S.tmSec, b.dataset.w); });
  document.getElementById("tmalert").onclick = () => tmAlertsToggle(t);
  const mi = document.getElementById("tmmin"); if (mi) mi.onchange = () => tmWin(t, S.tmSec, "minutes", mi.value);
  const vs = document.getElementById("tmver"); if (vs) vs.onchange = () => tmWin(t, S.tmSec, "version", vs.value);
  const tbl = document.getElementById("tmtable");
  tbl.onclick = async e => {
    const vb = e.target.closest("[data-ver]");
    if (vb) { const nv = vb.dataset.cur === "B" ? "A" : "B";
      try { await rpc("tm_teacher_assign", { p_token: S.tok, p_test: t.id, p_student: +vb.dataset.ver, p_version: nv }); tmPoll(t); } catch (err) { tmAlert(err.message); }
      return; }
    const sm = e.target.closest("[data-sepmv]");
    if (sm) { const on = sm.dataset.sepmv === "1", nm = sm.closest("tr").querySelector("td b").textContent;
      try { await rpc("tm_teacher_sepset", { p_token: S.tok, p_test: t.id, p_student: +sm.dataset.s, p_on: on });
        toast(on ? `${nm} is in the Separate setting group (for this and future tests). Unlock with the Separate setting code.` : `${nm} is back in the Room group (Room code).`, true); tmPoll(t); }
      catch (err) { tmAlert(err.message); }
      return; }
    const b = e.target.closest("[data-a]"); if (!b) return;
    const act = b.dataset.a; let val = null;
    if (act === "add_time") { val = prompt("Add how many minutes?", "5"); if (val === null) return; }
    if (act === "reopen") { val = prompt("Reopen and give this student how many minutes?", "10"); if (val === null) return; }
    if (act === "reset" && !confirm("Erase this student's attempt so they can start over? Their answers are deleted.")) return;
    if (act === "submit" && !confirm("Submit this student's test now?")) return;
    if (act === "part1" && !confirm("Send this student back to Section I (multiple choice)? Their Section II answers are kept, and they'll need to move on again.")) return;
    try { await rpc("tm_teacher_attempt", { p_token: S.tok, p_attempt: +b.dataset.id, p_action: act, p_value: val }); tmPoll(t); }
    catch (err) { tmAlert(err.message); } };
  tmPoll(t);
  clearInterval(S.tmTimer); S.tmTimer = setInterval(() => { if (S.tab === "tmlive" && document.visibilityState === "visible") tmPoll(t); }, 4000);
}
async function tmPoll(t) {
  let d; try { d = await rpc("tm_teacher_live", { p_token: S.tok, p_test: t.id, p_class: S.tmSec === "all" ? null : +S.tmSec }); } catch (e) { return; }
  d.students.forEach(x => x.section = x.section == null ? "" : String(x.section));
  let sep = null; try { sep = await rpc("tm_teacher_sep", { p_token: S.tok, p_test: t.id }); } catch (e) {}   // Separate setting group + codes (null until that update is run)
  const sepIds = new Set(sep ? sep.students : []); S.tmSepIds = sepIds;
  const tbl = document.getElementById("tmtable"); if (!tbl) return;
  const multiV = (t.versions || []).length > 1, clsV = ((t.windows.find(w => w.section === S.tmSec) || {}).version) || "A";
  const now = new Date(d.now), skew = now - new Date();
  const left = x => { const ms = new Date(x.deadline) - now; if (ms <= 0) return "0:00"; const m = Math.floor(ms / 60000); return m + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0"); };
  const ago = iso => { const s = Math.round((now - new Date(iso)) / 1000); return s < 60 ? s + "s" : Math.round(s / 60) + "m"; };
  const label = { exit_fullscreen: "left full screen", hidden: "switched tabs", unlock: "unlocked", start: "started", submit: "submitted", auto_submit: "auto-submitted", add_time: "time added", reopen: "reopened", bad_code: "wrong unlock code", print: "tried to print", break: "took a break", break_end: "back from break", next_part: "moved on to", back_to_part1: "sent back to Section I" };
  const order = { paused: 0, active: 1, not_started: 2, submitted: 3 };
  const rows = d.students.slice().sort((a, b) => sepIds.has(a.id) - sepIds.has(b.id) || order[a.status] - order[b.status] || a.last.localeCompare(b.last));
  const nSep = rows.filter(x => sepIds.has(x.id)).length;
  const sepCode = sec => sep && sep.codes[sec] || "----";
  const w0 = t.windows.find(x => x.section === S.tmSec) || {};
  const box = document.getElementById("tmsepbox");
  if (box) { box.innerHTML = sep && nSep && S.tmSec !== "all" ? `<span class="mutedtxt" style="margin-left:10px">🏫 Separate setting</span><span class="tmcode sep">${esc(sepCode(S.tmSec))}</span><button class="btn alt sm" id="tmsepnew" title="Make a new Separate setting code (the Room code doesn't change)">↻</button>` : "";
    const nb = document.getElementById("tmsepnew");
    if (nb) nb.onclick = async () => { if (!confirm("Make a new Separate setting code? The old one stops working; tell the proctor the new one.")) return;
      try { const r = await rpc("tm_teacher_sepnew", { p_token: S.tok, p_test: t.id, p_class: +S.tmSec }); toast(`New Separate setting code: ${r.code}`, true); tmPoll(t); } catch (err) { tmAlert(err.message); } }; }
  const c = s => rows.filter(x => x.status === s).length;
  document.getElementById("tmcount").innerHTML = `${c("submitted")} submitted · ${c("active")} working · ${c("paused") ? `<span style="color:#C62828">${c("paused")} paused</span> · ` : ""}${c("not_started")} not started${c("paused") > 1 ? ` <button class="btn sm" id="tmunall" style="margin-left:8px">🔓 Unlock all ${c("paused")}</button>` : ""}`;
  const ua = document.getElementById("tmunall");
  if (ua) ua.onclick = async () => {
    const ps = rows.filter(x => x.status === "paused");
    if (!confirm(`Unlock all ${ps.length} paused students?\n\n${ps.map(x => x.first + " " + x.last).join(", ")}`)) return;
    ua.disabled = true; ua.textContent = "Unlocking…";
    for (const x of ps) { try { await rpc("tm_teacher_attempt", { p_token: S.tok, p_attempt: x.attempt, p_action: "unlock", p_value: null }); } catch (e) {} }
    tmPoll(t); };
  document.getElementById("tmupd").textContent = "Live · updated " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
  tbl.innerHTML = `<thead><tr><th>Student</th>${S.tmSec === "all" ? "<th>Sec</th>" : ""}<th>Status</th>${multiV ? "<th title=\"Click A/B before a student starts to change their version\">Version</th>" : ""}<th>Progress</th><th>Time left</th><th>Flags</th><th></th></tr></thead><tbody>${rows.map(x => {
    const brk = (x.events || []).filter(e => e.kind === "break" || e.kind === "break_end").pop();
    const onBreak = x.status === "active" && brk && brk.kind === "break";
    const st = { not_started: `<span class="tmst ns">Not started</span>`, active: onBreak ? `<span class="tmst ns" style="background:#FFF1E6;color:#B34A00">☕ On break ${ago(brk.at)}</span>` : `<span class="tmst act">Working</span>`,
      paused: `<span class="tmst pau">⏸ Paused ${x.paused_at ? ago(x.paused_at) : ""}</span>`, submitted: `<span class="tmst sub">✓ Submitted${x.auto ? " (auto)" : ""}</span>` }[x.status];
    const ev = (x.events || []).filter(e => !["start"].includes(e.kind));
    const flags = x.pauses ? `<span title="${esc(ev.map(e => new Date(e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "  " + (label[e.kind] || e.kind) + (e.kind === "next_part" ? " " + e.detail : "")).join("\n"))}" style="cursor:help">⚠️ left ${x.pauses}×</span>` : "";
    const sect = x.attempt && x.parts > 1 && x.status !== "submitted" ? ` <small class="mutedtxt" title="Which section they're working on">§${["", "I", "II", "III"][x.part] || x.part}</small>` : "";
    const isSep = sepIds.has(x.id);
    const mv = !sep ? "" : isSep ? `<button class="linkbtn2 sepadd" data-sepmv="0" data-s="${x.id}" title="Move ${esc(x.first)} back to the Room group (Room code)">↩ room</button>`
      : `<button class="linkbtn2 sepadd" data-sepmv="1" data-s="${x.id}" title="Testing somewhere else? Move ${esc(x.first)} to the Separate setting group (its own code, for every test)">🏫 separate</button>`;
    const head = isSep && !rows.slice(0, rows.indexOf(x)).some(r => sepIds.has(r.id))
      ? `<tr><td colspan="8" style="background:#EEF5FB;font-weight:800;color:#1F6FA8;padding:7px 12px">🏫 Separate setting · ${nSep} student${nSep === 1 ? "" : "s"}${S.tmSec === "all"
          ? ` <span class="mutedtxt" style="font-weight:600">· codes: ${t.windows.map(w => `${esc(w.label)} ${esc(sepCode(w.section))}`).join(", ")}</span>`
          : ` · code <span style="font-family:ui-monospace,monospace;letter-spacing:.08em">${esc(sepCode(S.tmSec))}</span>`}</td></tr>` : "";
    const roomHead = nSep && !isSep && rows.indexOf(x) === 0
      ? `<tr><td colspan="8" style="background:#F3F7FA;font-weight:800;color:#1B2733;padding:7px 12px">Room · ${rows.length - nSep} student${rows.length - nSep === 1 ? "" : "s"}${S.tmSec === "all" ? "" : ` · code <span style="font-family:ui-monospace,monospace;letter-spacing:.08em">${esc(w0.code || "----")}</span>`}</td></tr>` : "";
    return `${roomHead}${head}<tr class="${x.status === "paused" ? "tmpaused" : ""}"><td><b>${esc(x.last)}</b>, ${esc(x.first)}${x.is_test ? " <span class='mutedtxt'>(test)</span>" : ""}${mv}</td>
      ${S.tmSec === "all" ? `<td><span class="tag sec">${esc(tmCls(x.section))}</span></td>` : ""}
      <td>${st}${sect}</td>
      ${multiV ? `<td>${x.attempt ? `<span class="tag ${x.version === "B" ? "" : "sec"}" title="Version this student is taking">${esc(x.version)}</span>`
        : `<button class="vbtn ${(x.assigned || clsV) === "B" ? "b" : ""}" data-ver="${x.id}" data-cur="${esc(x.assigned || (clsV === "mix" ? "A" : clsV))}" title="Click to switch this student's version">${esc(x.assigned || (clsV === "mix" ? "Mixed" : clsV))}${x.assigned ? "" : " <small>(class)</small>"}</button>`}</td>` : ""}
      <td>${x.attempt ? `<div class="row" style="gap:6px;flex-wrap:nowrap"><div class="tmbar"><i style="width:${Math.round(100 * x.answered / Math.max(1, x.total))}%"></i></div><small>${x.answered}/${x.total}</small></div>` : ""}</td>
      <td>${x.status === "active" || x.status === "paused" ? left(x) + (x.extra_min ? ` <small class="mutedtxt">(+${x.extra_min})</small>` : "") : ""}</td>
      <td>${flags}</td>
      <td><div class="row" style="justify-content:flex-end;flex-wrap:nowrap">
        ${x.status === "paused" ? `<button class="btn sm" data-a="unlock" data-id="${x.attempt}">🔓 Unlock</button>` : ""}
        ${x.status === "active" || x.status === "paused" ? `<button class="btn alt sm" data-a="add_time" data-id="${x.attempt}">+ time</button><button class="btn alt sm" data-a="submit" data-id="${x.attempt}">Submit</button>` : ""}
        ${x.part > 1 && x.status !== "submitted" ? `<button class="btn alt sm" data-a="part1" data-id="${x.attempt}" title="Let this student back into Section I (for example, if they moved on by accident)">↩ Section I</button>` : ""}
        ${x.status === "submitted" ? `<button class="btn alt sm" data-a="reopen" data-id="${x.attempt}">Reopen</button>` : ""}
        ${x.attempt ? `<button class="btn warn sm" data-a="reset" data-id="${x.attempt}" title="Erase this attempt">Reset</button>` : ""}
      </div></td></tr>`; }).join("") || `<tr><td colspan="8" class="mutedtxt" style="padding:16px">No students in this class.</td></tr>`}</tbody>`;
}

// ---- Lockout alerts: a laptop notification and a flashing tab title (no sound) when a student's test pauses.
// Runs on a worker timer so it keeps checking while the dashboard is in the background (or on another dashboard tab).
const TMW = { on: false, test: null, seen: new Set(), first: true, worker: null, title: null };
function tmAlertsBtn(t) {
  const on = TMW.on && TMW.test === t.id;
  return `<button class="btn ${on ? "" : "alt"} sm" id="tmalert" title="${on ? "Click to turn off" : "Get a notification on this laptop when a student is locked out"}">${on ? "🔔 Lockout alerts on" : "🔕 Turn on lockout alerts"}</button>`;
}
async function tmAlertsToggle(t) {
  if (TMW.on && TMW.test === t.id) { tmAlertsStop(); toast("Lockout alerts are off."); renderTests(); return; }
  if ("Notification" in window && Notification.permission === "default") { try { await Notification.requestPermission(); } catch (e) {} }
  Object.assign(TMW, { on: true, test: t.id, name: t.title, seen: new Set(), first: true, title: TMW.title || document.title });
  if (!TMW.worker) {
    const src = "let h; onmessage = e => { clearInterval(h); if (e.data) h = setInterval(() => postMessage(1), e.data); };";
    TMW.worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    TMW.worker.onmessage = tmWatch;
  }
  TMW.worker.postMessage(5000); tmWatch();
  const ok = "Notification" in window && Notification.permission === "granted";
  toast(ok ? "Lockout alerts are on. Keep this dashboard open; it can be in the background."
           : "Lockout alerts are on: the tab title will show who is locked out. Pop-up notifications are blocked in this browser.", true);
  renderTests();
}
function tmAlertsStop() { TMW.on = false; if (TMW.worker) TMW.worker.postMessage(0); if (TMW.title) document.title = TMW.title; }
async function tmWatch() {
  if (!TMW.on || !S.tok) return;
  let d; try { d = await rpc("tm_teacher_live", { p_token: S.tok, p_test: TMW.test, p_class: null }); } catch (e) { return; }
  const paused = d.students.filter(x => x.status === "paused"), key = x => x.attempt + "|" + x.paused_at;
  const fresh = paused.filter(x => !TMW.seen.has(key(x)));
  TMW.seen = new Set(paused.map(key));
  if (fresh.length && !TMW.first) tmNotify(fresh, paused.length);
  TMW.first = false;
  document.title = paused.length ? `⏸ ${paused.length} locked out · ${TMW.title}` : TMW.title;
  const tt = (S.tm || []).find(x => x.id === TMW.test);
  if (fresh.length && tt && S.tab === "tmlive" && S.tmT === TMW.test && document.getElementById("tmtable")) tmPoll(tt);
}
function tmNotify(fresh, total) {
  const why = { exit_fullscreen: "left full screen", hidden: "switched tabs", print: "tried to print" };
  const reason = x => { const e = (x.events || []).filter(e => why[e.kind]).pop(); return e ? why[e.kind] : "paused"; };
  const grp = x => (S.tmSepIds && S.tmSepIds.has(x.id)) ? " · separate setting" : "";
  const names = fresh.map(x => `${x.first} ${x.last}` + (fresh.length === 1 ? ` (${reason(x)}${grp(x)})` : grp(x) ? " (separate setting)" : "")).join(", ");
  const title = fresh.length === 1 ? `🔒 ${fresh[0].first} ${fresh[0].last} is locked out` : `🔒 ${fresh.length} students are locked out`;
  const body = (fresh.length === 1 ? reason(fresh[0]).replace(/^./, c => c.toUpperCase()) + grp(fresh[0]) : names) + (total > fresh.length ? ` · ${total} locked out in all` : "") + ` · ${TMW.name}`;
  if ("Notification" in window && Notification.permission === "granted") {
    try { const n = new Notification(title, { body, tag: "tm-lockout", renotify: true, icon: "img/wolf.png" });
      n.onclick = () => { window.focus(); if (S.tab !== "tmlive") goTab("tmlive"); n.close(); }; } catch (e) {}
  }
  toast(title + (fresh.length > 1 ? ": " + names : ""));
}

// ---- Results: release, scores, and how each question went (key can be changed; grades update)
async function tmResults(t) {
  const body = document.getElementById("tmbody"); body.innerHTML = `<div class="card mutedtxt">Loading…</div>`;
  let d; try { d = await tmAutoGrade(t, tmNormR(await rpc("tm_teacher_results", { p_token: S.tok, p_test: t.id }))); } catch (e) { body.innerHTML = `<div class="card err">${esc(e.message)}</div>`; return; }
  if (!S.tmRsec) S.tmRsec = "all";
  const subs = d.attempts.filter(a => a.status === "submitted" && !a.is_test && (S.tmRsec === "all" || a.section === S.tmRsec));
  const avg = subs.length ? subs.reduce((p, a) => p + a.score / a.possible, 0) / subs.length * 100 : null;
  const qs = d.questions.slice().sort((p, q) => p.sort - q.sort || p.version.localeCompare(q.version));
  const multi = new Set(qs.map(q => q.version)).size > 1;
  const frqs = qs.filter(q => q.kind === "frq"), hasF = frqs.length > 0;
  const mcOf = a => qs.filter(q => q.kind !== "frq" && !q.removed && (a.qids || []).includes(q.id));
  const mcPts = a => mcOf(a).reduce((p, q) => p + (tmRight(a, q) ? +q.points : 0), 0);
  const fGot = a => frqs.filter(q => !q.removed && (a.qids || []).includes(q.id));
  const fConf = a => fGot(a).reduce((p, q) => p + (a.grades[q.id] ? +a.grades[q.id].points : 0), 0);
  const fEst = a => fGot(a).reduce((p, q) => p + (a.grades[q.id] ? +a.grades[q.id].points : frqSuggest(q, a.answers[q.id]).pts), 0);
  const pendSec = sec => d.attempts.filter(a => a.status === "submitted" && !a.is_test && a.section === sec).reduce((p, a) => p + (a.pending || 0), 0);
  body.innerHTML = `
    <div class="card"><h2 style="margin-top:0">Release scores</h2>
      <p class="mutedtxt" style="margin-top:-4px">Students see only their score (out of ${fmtN(t.possible)}) on the test page after you release it for their class.</p>
      <div class="row">${t.windows.map(w => `<div class="row" style="gap:6px;border:1px solid var(--line);border-radius:10px;padding:6px 10px">
        <b>${esc(w.label)}</b> <span class="mutedtxt">${w.submitted} submitted</span>
        ${w.released ? `<span class="tmst sub">Released</span><button class="btn alt sm" data-rel="unrelease" data-s="${esc(w.section)}">Hide</button>`
          : `<button class="btn sm" data-rel="release" data-s="${esc(w.section)}" ${w.submitted ? "" : "disabled"}>Release</button>`}
        ${hasF && pendSec(w.section) ? `<span class="mutedtxt" title="Free-response parts not graded yet">✍️ ${pendSec(w.section)} to grade</span>` : ""}</div>`).join("")}</div></div>
    <div class="card rtools"><div class="rrow" style="margin-top:0"><span class="rlab">Class</span><div class="chips">
      <button class="tmchip ${S.tmRsec === "all" ? "on" : ""}" data-rsec="all">All</button>
      ${t.windows.map(w => `<button class="tmchip ${S.tmRsec === w.section ? "on" : ""}" data-rsec="${esc(w.section)}">${esc(w.label)}</button>`).join("")}</div>
      <span style="margin-left:auto"><b>${subs.length}</b> submitted${avg != null ? ` · average <b>${r1(avg)}%</b>` : ""}</span>
      <button class="btn alt sm" id="tmcvgo" ${subs.length ? "" : "disabled"}>⬆ Send scores to Canvas</button></div></div>
    <div class="card" id="tmcv" style="display:${S.tmCv ? "block" : "none"}"><h2 style="margin-top:0">Send scores to Canvas</h2>
      <p class="mutedtxt" style="margin-top:-4px">Uses the scores below for <b>${S.tmRsec === "all" ? "all classes" : esc(tmCls(S.tmRsec))}</b> (${subs.length} submitted).
        Students who haven't submitted are left blank, so Canvas keeps whatever it has for them.${hasF && subs.some(a => a.pending) ? ` <b style="color:#B34A00">${subs.filter(a => a.pending).length} student${subs.filter(a => a.pending).length === 1 ? " has" : "s have"} free-response parts not graded yet; those parts count as 0.</b>` : ""}</p>
      <h3 style="margin:12px 0 4px">Fill in your Canvas gradebook (recommended)</h3>
      <ol class="mutedtxt" style="margin-top:0"><li>In Canvas, open <b>Grades → Export → Export Entire Gradebook</b> and save the CSV.</li>
        <li>Choose that file below, then pick the test's Canvas column (or let it make a new one).</li>
        <li>Download the filled-in file, then in Canvas use <b>Grades → Import</b> and upload it. Canvas shows you the changes before saving.</li></ol>
      <input type="file" id="tmcvfile" accept=".csv,text/csv"><div id="tmcvmap"></div>
      <h3 style="margin:16px 0 4px">Or download a simple score sheet</h3>
      <p class="mutedtxt" style="margin-top:0">One row per student with score and points possible. Handy for records; Canvas can't import this one directly.</p>
      <button class="btn alt sm" id="tmcsv">⬇ Download score sheet (CSV)</button></div>
    <div class="card" style="padding:0"><h2 style="padding:14px 16px 0;margin:0">Questions</h2>
      <p class="mutedtxt" style="padding:0 16px">Green is the key. Click a different letter to change the key; every score updates right away.</p>
      <div style="overflow:auto"><table class="t"><thead><tr><th>#</th><th>Question</th><th>% right</th><th>Answers chosen</th></tr></thead><tbody>
      ${qs.map((q, k) => { const got = subs.filter(a => (a.qids || []).includes(q.id)), n = got.length, cnt = {}; let right = 0;
        got.forEach(a => { const v = a.answers[q.id]; cnt[v ?? "—"] = (cnt[v ?? "—"] || 0) + 1; if (tmRight(a, q)) right++; });
        let pct = n ? Math.round(100 * right / n) : null;
        if (q.kind === "frq") { const g = got.filter(a => a.grades[q.id]); pct = g.length ? Math.round(100 * g.reduce((p, a) => p + +a.grades[q.id].points, 0) / (g.length * q.points)) : null;
          cnt.g = g.length; }
        const txt = tmPlain(q.prompt);
        return `<tr style="${q.removed ? "opacity:.5" : ""}"><td style="white-space:nowrap"><b>${esc(q.label || q.sort)}</b>${q.removed ? ` <span class="tag" style="background:#FDECEC;color:#B71C1C">removed</span>` : ""}${multi && qs.some(x => x.sort === q.sort && x.version !== q.version) ? ` <span class="tag sec">${esc(q.version)}</span>` : ""}${n ? `<div class="mutedtxt" style="font-size:.75rem">${n} took it</div>` : ""}</td><td style="max-width:460px"><span title="${esc(txt)}">${esc(txt.slice(0, 120))}${txt.length > 120 ? "…" : ""}</span></td>
          <td><b style="color:${pct == null ? "inherit" : pct < 50 ? "#C62828" : pct < 75 ? "#B34A00" : "#2E7D32"}">${pct == null ? "—" : pct + "%"}</b></td>
          <td>${q.kind === "mc" ? `<div class="tmdist">${q.choices.map(c => `<span class="${c.id === q.answer.id ? "key" : ""}" data-key="${esc(c.id)}" data-q="${esc(q.id)}" title="${esc(c.html.replace(/<[^>]+>/g, ""))}">${esc(c.id)} ${cnt[c.id] || 0}</span>`).join("")}${cnt["—"] ? `<span class="mutedtxt">blank ${cnt["—"]}</span>` : ""}</div>` : q.kind === "frq" ? `<span class="mutedtxt">${cnt.g}/${n} graded · avg of graded, out of ${fmtN(q.points)} pts</span>`
            : `<div class="tmdist"><span class="key" title="The key (edit it on the Questions tab)">key ${esc(tmNumKey(q))}</span>${Object.entries(cnt).filter(([k]) => k !== "—").sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, m]) => `<span title="${m} student${m === 1 ? "" : "s"} answered ${esc(k)}">${esc(k)} · ${m}</span>`).join("")}${cnt["—"] ? `<span class="mutedtxt">blank ${cnt["—"]}</span>` : ""}</div>`}</td></tr>`; }).join("")}
      </tbody></table></div></div>
    <div class="card" style="padding:0"><h2 style="padding:14px 16px 0;margin:0">Scores</h2><div style="overflow:auto"><table class="t">
      <thead><tr><th>Student</th><th>Sec</th><th>Score</th><th>%</th>${hasF ? "<th>Auto-scored</th><th>Free response</th>" : ""}<th>Submitted</th><th>Left full screen</th></tr></thead><tbody>
      ${subs.map(a => `<tr><td><b>${esc(a.last)}</b>, ${esc(a.first)}</td><td><span class="tag sec">${esc(tmCls(a.section))}</span></td><td><b>${fmtN(a.score)}</b> / ${fmtN(a.possible)}${a.pending ? ` <div class="mutedtxt" style="font-size:.75rem" title="Includes suggested points for parts you haven't graded">est. ${fmtN(mcPts(a) + fEst(a))}</div>` : ""}</td>
        <td>${r1(100 * a.score / a.possible)}%</td>
        ${hasF ? `<td>${fmtN(mcPts(a))} / ${fmtN(mcOf(a).reduce((p, q) => p + +q.points, 0))}</td><td>${fmtN(fConf(a))} / ${fmtN(fGot(a).reduce((p, q) => p + +q.points, 0))}${a.pending ? ` <span class="tmst ns" style="background:#FFF1E6;color:#B34A00">${a.pending} to grade</span>` : " ✓"}</td>` : ""}<td>${fmtDT(a.submitted_at)}${a.auto ? " <span class='mutedtxt'>(auto)</span>" : ""}</td><td>${a.pauses ? "⚠️ " + a.pauses + "×" : ""}</td></tr>`).join("")
        || `<tr><td colspan="8" class="mutedtxt" style="padding:16px">No submitted tests yet.</td></tr>`}</tbody></table></div></div>`;
  body.querySelectorAll("[data-rel]").forEach(b => b.onclick = () => {
    const pd = hasF ? pendSec(b.dataset.s) : 0;
    if (b.dataset.rel === "release" && !confirm((pd ? `${pd} free-response part${pd === 1 ? " hasn't" : "s haven't"} been graded in this class yet. Ungraded parts count as 0 until you grade them.\n\n` : "") + "Release scores to this class? Students will see their score on the test page.")) return;
    tmWin(t, b.dataset.s, b.dataset.rel); });
  body.querySelectorAll("[data-rsec]").forEach(b => b.onclick = () => { S.tmRsec = b.dataset.rsec; tmResults(t); });
  body.querySelectorAll("[data-key]").forEach(b => b.onclick = async () => {
    const q = qs.find(x => x.id === b.dataset.q); if (q.answer.id === b.dataset.key) return;
    if (!confirm(`Change the key for this question to ${b.dataset.key}? Every student's score updates.`)) return;
    try { await rpc("tm_teacher_key", { p_token: S.tok, p_q: q.id, p_answer: { id: b.dataset.key } }); tmResults(t); } catch (e) { tmAlert(e.message); } });
  document.getElementById("tmcvgo").onclick = () => { S.tmCv = !S.tmCv; const c = document.getElementById("tmcv"); c.style.display = S.tmCv ? "block" : "none"; if (S.tmCv) c.scrollIntoView({ behavior: "smooth", block: "start" }); };
  document.getElementById("tmcvfile").onchange = async e => { const f = e.target.files[0]; if (f) tmCanvasMap(t, subs, csvParse(await f.text())); };
  document.getElementById("tmcsv").onclick = () => {
    const rows = [["Last", "First", "Class", "Score", "Possible", "Percent"], ...subs.map(a => [a.last, a.first, tmCls(a.section), fmtN(a.score), fmtN(a.possible), r1(100 * a.score / a.possible)])];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const el = document.createElement("a"); el.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    el.download = `${t.title.replace(/[^\w ]+/g, "")} scores.csv`; el.click(); };
}


// ---- Canvas import: fill the test's column in the teacher's own Canvas gradebook export (same idea as Homework → Export to Canvas)
function tmCanvasMap(t, subs, rows) {
  const box = document.getElementById("tmcvmap");
  if (!rows.length || norm(rows[0][0]) !== "student") { box.innerHTML = `<div class="err">That doesn't look like a Canvas gradebook export (the first column should be "Student").</div>`; return; }
  const head = rows[0];
  let idEnd = head.findIndex(h => norm(h) === "section"); if (idEnd < 0) idEnd = Math.max(1, head.findIndex(h => norm(h) === "sis login id"));
  const cols = head.slice(idEnd + 1).map((h, i) => ({ h, i: i + idEnd + 1 })).filter(c => /\(\d+\)\s*$/.test(c.h));
  const ppRow = rows.find(r => /points possible/i.test(r[0] || ""));
  const words = norm(t.title).split(" ").filter(w => w.length > 2 && !["test", "the", "and"].includes(w));
  const score = c => norm(c.h).includes(norm(t.title)) ? 99 : words.filter(w => norm(c.h).includes(w)).length;
  const best = cols.slice().sort((x, y) => score(y) - score(x))[0];
  const guess = best && score(best) >= Math.max(1, words.length) ? best : null;
  const ptsOf = c => ppRow ? parseFloat(ppRow[c.i]) : NaN;
  box.innerHTML = `<div class="card" style="margin-top:12px;background:#FAFCFE">
    <div class="row" style="margin:6px 0;flex-wrap:wrap"><b>${esc(t.title)}</b> → <select id="tmcvcol"><option value="new">➕ New column: "${esc(t.title)}" (out of ${fmtN(t.possible)})</option>
      ${cols.map(c => `<option value="${c.i}" ${guess && guess.i === c.i ? "selected" : ""}>${esc(c.h)}${isNaN(ptsOf(c)) ? "" : ` · ${fmtN(ptsOf(c))} pts`}</option>`).join("")}</select></div>
    <div id="tmcvnote" class="mutedtxt" style="margin:4px 0 8px"></div>
    <button class="btn" id="tmcvmk">⬇ Download file for Canvas import</button><div id="tmcvrep"></div></div>`;
  const sel = document.getElementById("tmcvcol"), note = document.getElementById("tmcvnote");
  const scaleTo = () => { if (sel.value === "new") return +t.possible; const p = ptsOf(cols.find(c => c.i === +sel.value)); return isNaN(p) || p <= 0 ? +t.possible : p; };
  const showNote = () => { const P = scaleTo();
    note.innerHTML = Math.abs(P - t.possible) < 1e-9 ? `Scores go in as points out of ${fmtN(t.possible)}, the same as this test.`
      : `That Canvas column is out of <b>${fmtN(P)}</b> and this test is out of <b>${fmtN(t.possible)}</b>, so scores are scaled: a student with ${fmtN(t.possible)} / ${fmtN(t.possible)} gets ${fmtN(P)} in Canvas (same percent).`; };
  sel.onchange = showNote; showNote();
  document.getElementById("tmcvmk").onclick = () => {
    const P = scaleTo(), isNew = sel.value === "new", col = isNew ? -1 : +sel.value;
    const val = a => { const v = a.possible ? a.score / a.possible * P : 0; return String(Math.round(v * 100) / 100); };
    const out = [[...head.slice(0, idEnd + 1), isNew ? t.title : head[col]]], matched = new Set(), miss = [];
    const byName = subs.map(a => ({ a, l: norm(a.last), f: norm(a.first) }));
    for (const r of rows.slice(1)) {
      const name = r[0] || "";
      if (/points possible/i.test(name)) { out.push([...r.slice(0, idEnd + 1), isNew ? String(t.possible) : r[col]]); continue; }
      if (/^student, test$/i.test(name.trim())) continue;
      const [cl, cf = ""] = name.split(",").map(norm);
      const hit = byName.find(x => x.l === cl && (cf.startsWith(x.f) || x.f.startsWith(cf.split(" ")[0] || "#")))
               || byName.find(x => x.l === cl && byName.filter(y => y.l === cl).length === 1);
      if (!hit) { miss.push(name); out.push([...r.slice(0, idEnd + 1), ""]); continue; }
      matched.add(hit.a.student_id); out.push([...r.slice(0, idEnd + 1), val(hit.a)]);
    }
    const here = subs.filter(a => !matched.has(a.student_id));
    download(`canvas_import_${t.title.replace(/[^\w]+/g, "_")}.csv`, out);
    document.getElementById("tmcvrep").innerHTML = `<div class="ok">Filled in ${matched.size} score${matched.size === 1 ? "" : "s"}. File downloaded.</div>
      ${here.length ? `<div class="err">Submitted here but not found in the Canvas file (left out): ${here.map(a => esc(a.first + " " + a.last)).join("; ")}</div>` : ""}
      ${miss.length ? `<div class="mutedtxt" style="margin-top:6px">In Canvas with no submitted test here (left blank): ${miss.map(esc).join("; ")}</div>` : ""}`;
  };
}

// ---- Grade FRQs: rubric checklist with auto-suggestions; the teacher confirms every score
// Rubric checks (from the private question file): num{f,min,max}, numin{f?,min,max}, re{re,f?}, eq{f,v}, has{f,v}, lacks{f,v}, all[], any[]
const frqNorm = t => String(t ?? "").toLowerCase().replace(/[−–—]/g, "-").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/≈/g, "=");   // same length, so highlights line up
function frqNum(t) {
  let x = frqNorm(t).replace(/,(?=\d{3}\b)/g, "");
  if (x.includes("=")) x = x.slice(x.lastIndexOf("=") + 1);
  const fr = x.match(/^\s*(-?\d*\.?\d+)\s*\/\s*(-?\d*\.?\d+)\s*$/); if (fr && +fr[2]) return +fr[1] / +fr[2];
  const m = x.match(/-?\d*\.?\d+(e-?\d+)?/); if (!m) return null;
  return x.slice(m.index + m[0].length).trim().startsWith("%") ? +m[0] / 100 : +m[0];
}
// A typed number is "clear" when there's exactly one value: "20", "x = 20 feet", "$25", "-5/2". Not "±20", "20 or -20", "twenty".
function frqClear(t) {
  let x = frqNorm(t).replace(/,(?=\d{3}\b)/g, "");
  if (x.includes("=")) x = x.slice(x.lastIndexOf("=") + 1);
  if (/±|\bor\b|\band\b/.test(x)) return false;
  if (/^\s*\$?\s*-?\d*\.?\d+\s*\/\s*-?\d*\.?\d+\s*$/.test(x)) return true;
  return (x.match(/\d*\.?\d+/g) || []).length === 1;
}
// Is a typed expression equivalent to the key? Compared by value at several points; form = "factored" | "standard" | null.
function frqExpr(c, A) {
  const raw = String(A[c.f] ?? "").trim(); if (!raw) return { ok: false, sure: true };
  if (c.nocant && /can\s*(no|')?t|not\s+(be\s+)?(possible|factor|done)|prime|impossible/i.test(raw)) return { ok: false, sure: true };   // "cannot be done" on one that can
  const vars = [...new Set((c.equiv.match(/[a-z]/gi) || []))], pts = [[1.37], [-2.61], [0.53], [3.19], [-0.77]].map(p => vars.map((_, i) => p[0] + i * 0.41));
  const key = EOC.evalExpr(c.equiv, vars, pts), got = EOC.evalExpr(raw.replace(/\s*=\s*0\s*$/, ""), vars, pts);
  if (!key) return { ok: false, sure: false };
  if (!got) return { ok: false, sure: false };                       // couldn't read it: you decide
  const same = key.every((k, i) => Math.abs(k - got[i]) <= 1e-6 * Math.max(1, Math.abs(k)));
  if (!same) return { ok: false, sure: true };
  const s = frqNorm(raw).replace(/\s+/g, "").replace(/=0$/, "");
  const form = c.form === "factored" ? /^-?\d*\.?\d*(\([^()]+\)){2}$|^-?\d*\.?\d*\([^()]+\)\^2$/.test(s.replace(/\*/g, ""))
    : c.form === "standard" ? !/[()]/.test(s) : true;
  return { ok: form, sure: form };                                  // right value but unusual form: you decide
}
// Checks: num{f,min,max} numin{f?,min,max} re{re,f?,sure?} eq{f,v} has{f,v} lacks{f,v} set{f|fs,v,tol} expr{f,equiv,form} all[] any[]
// Each gives {ok, sure}. Only "sure" results are scored automatically; anything else waits for the teacher.
function frqEval(n, A) {
  const keys = f => f ? [f] : Object.keys(A), blank = f => !String(A[f] ?? "").trim();
  const NO = { ok: false, sure: true, ev: [] }, ASK = { ok: false, sure: false, ev: [] };
  const inR = (v, c) => v != null && !isNaN(v) && (c.min != null ? v >= c.min - 1e-9 && v <= c.max + 1e-9 : Math.abs(v - c.v) <= (c.tol || 0) + 1e-9);
  if (n.num) { if (blank(n.num.f)) return NO; const v = frqNum(A[n.num.f]);
    if (v == null || !frqClear(A[n.num.f])) return Object.assign({}, ASK, { ok: inR(v, n.num) });
    return { ok: inR(v, n.num), sure: true, ev: [] }; }
  if (n.set) {   // numbers in these boxes match these values, in any order (e.g. two solutions)
    const raw = n.set.f ? String(A[n.set.f] || "").split(",").filter(t => t.trim()) : n.set.fs.map(f => A[f]).filter(t => String(t ?? "").trim());
    if (!raw.length) return NO;
    if (raw.some(t => frqNum(t) == null || !frqClear(t))) return ASK;
    const got = raw.map(frqNum), left = n.set.v.slice();
    if (got.length !== left.length) return NO;
    for (const g of got) { const i = left.findIndex(v => Math.abs(v - g) <= (n.set.tol || 0) + 1e-9); if (i < 0) return NO; left.splice(i, 1); }
    return { ok: true, sure: true, ev: [] }; }
  if (n.has || n.lacks) {   // "select all": is this option checked? (a blank answer earns no "does not select" points)
    const c = n.has || n.lacks, picked = String(A[c.f] || "").split(", ").filter(Boolean), on = picked.includes(c.v);
    return { ok: n.has ? on : picked.length > 0 && !on, sure: true, ev: [] }; }
  if (n.eq) return { ok: String(A[n.eq.f] || "").trim().toLowerCase() === String(n.eq.v).toLowerCase(), sure: true, ev: [] };
  if (n.expr) return Object.assign({ ev: [] }, frqExpr(n.expr, A));
  if (n.numin || n.re) {
    const fs = keys((n.numin || n).f); if (fs.every(blank)) return NO;      // nothing written: no credit
    const ev = []; let ok = false;
    for (const f of fs) { const t = frqNorm(A[f]); if (!t) continue;
      if (n.re) { const m = t.match(new RegExp(n.re, "i")); if (m) { ok = true; ev.push({ f, s: m.index, e: m.index + m[0].length }); } }
      else for (const m of t.matchAll(/-?\d*\.?\d+/g)) { if (inR(+m[0], n.numin)) { ok = true; ev.push({ f, s: m.index, e: m.index + m[0].length }); break; } } }
    return { ok, sure: !!(n.re && n.sure), ev };
  }
  if (n.paper || !(n.all || n.any)) return { ok: true, sure: false, ev: [] };   // work is on the paper copy (hybrid tests): always yours to confirm
  const rs = (n.all || n.any).map(c => frqEval(c, A)), ev = rs.filter(r => r.ok).flatMap(r => r.ev);
  if (n.all) {
    if (rs.some(r => !r.ok && r.sure)) return NO;                         // a required piece is definitely wrong
    return rs.every(r => r.ok) ? { ok: true, sure: rs.every(r => r.sure), ev } : ASK;
  }
  if (rs.some(r => r.ok && r.sure)) return { ok: true, sure: true, ev };
  if (rs.every(r => !r.ok && r.sure)) return NO;
  return { ok: rs.some(r => r.ok), sure: false, ev };
}
// A student's answer to one free-response part, normalized so "the same answer" matches across students:
// spacing, capital letters, − vs -, ² vs ^2, and the order of solutions or checked boxes don't matter. Work lines are ignored.
function frqFp(q, A) {
  A = A || {};
  const norm = v => String(v ?? "").toLowerCase().replace(/[−–]/g, "-").replace(/²/g, "^2").replace(/[×·]/g, "*").replace(/\s+/g, "");
  const out = {};
  for (const f of ((q.spec || {}).fields || [])) {
    if (f.type === "lines") continue;
    if (f.type === "table") { for (const id of f.ids || []) out[id] = norm(A[id]); continue; }
    let v = A[f.id];
    if (f.type === "nums") v = String(v || "").split(",").map(norm).filter(Boolean).sort().join(",");
    else if (f.type === "checks") v = String(v || "").split(", ").map(norm).filter(Boolean).sort().join("|");
    else v = norm(v);
    out[f.id] = v;
  }
  return Object.values(out).some(Boolean) ? JSON.stringify(out) : "";
}
function frqRule(q, A) { const fp = (q.rules || []).length ? frqFp(q, A) : ""; return fp ? q.rules.find(r => r.fp === fp) || null : null; }
function frqSuggest(q, A) {
  A = A || {};
  const rule = frqRule(q, A);
  if (rule) {   // the teacher's "same score for everyone with this answer" decision wins
    const els = ((q.answer || {}).elements || []).map(e => Object.assign({}, e, { ok: +(rule.el || {})[e.id] > 0, sure: true, ev: [], st: "rule" }));
    return { els, pts: +rule.pts, allSure: true, blank: false, rule };
  }
  const els = ((q.answer || {}).elements || []).map(e => {
    const paper = JSON.stringify(e.check || {}).includes('"paper":true');
    let r = frqEval(e.check || {}, A);
    if (e.check && e.check.paper) r = { ok: false, sure: false, ev: [] };   // reasoning that lives only on paper: no suggested credit
    return Object.assign({}, e, r, { st: r.ok ? (r.sure ? "auto" : paper ? "pfound" : "found") : (r.sure ? "miss" : paper ? "paper" : "nf") }); });
  return { els, pts: els.reduce((p, e) => p + (e.ok ? +e.pts : 0), 0), allSure: els.every(e => e.sure), blank: !Object.keys(A).length };
}
// Score every answer the checker is sure about (check boxes, number boxes, solutions, typed expressions, blanks).
// Runs whenever Results or Grade opens. Grades you gave yourself are never changed; automatic ones follow key edits.
async function tmRulesOn(t, d) {
  let rs = null; try { rs = await rpc("tm_teacher_rules", { p_token: S.tok, p_test: t.id }); } catch (e) {}   // null until that update is run
  d.rulesOn = Array.isArray(rs); d.questions.forEach(q => { q.rules = d.rulesOn ? rs.filter(r => r.q === q.id) : []; });
  return d;
}
async function tmAutoGrade(t, d) {
  d = await tmRulesOn(t, d);
  const frqs = d.questions.filter(q => q.kind === "frq" && !q.removed), rows = [], dels = [];
  for (const a of d.attempts) {
    if (a.status !== "submitted") continue;
    for (const q of frqs) {
      if (!(a.qids || []).includes(q.id)) continue;
      const g = a.grades[q.id]; if (g && !g.auto) continue;
      const sg = frqSuggest(q, a.answers[q.id]);
      if (sg.allSure) {
        const el = Object.fromEntries(sg.els.map(e => [e.id, e.ok ? +e.pts : 0]));
        if (!g || +g.points !== sg.pts || JSON.stringify(g.elements) !== JSON.stringify(el)) rows.push({ a: a.id, q: q.id, el, pts: sg.pts });
      } else if (g) dels.push({ a: a.id, q: q.id });
    }
  }
  if (!rows.length && !dels.length) return d;
  await rpc("tm_teacher_autograde", { p_token: S.tok, p_test: t.id, p_save: JSON.stringify(rows), p_clear: JSON.stringify(dels) });
  return tmRulesOn(t, tmNormR(await rpc("tm_teacher_results", { p_token: S.tok, p_test: t.id })));
}
async function tmGrade(t) {
  const body = document.getElementById("tmbody"); body.innerHTML = `<div class="card mutedtxt">Loading…</div>`;
  let d; try { d = await tmAutoGrade(t, tmNormR(await rpc("tm_teacher_results", { p_token: S.tok, p_test: t.id }))); } catch (e) { body.innerHTML = `<div class="card err">${esc(e.message)}</div>`; return; }
  S.tmGd = d; tmGradeDraw(t);
}
function tmGradeDraw(t) {
  const d = S.tmGd, body = document.getElementById("tmbody"); if (!body) return;
  const frqs = d.questions.filter(q => q.kind === "frq" && !q.removed).sort((a, b) => a.sort - b.sort || a.version.localeCompare(b.version));
  if (!frqs.length) { body.innerHTML = `<div class="card mutedtxt">This test has no free-response questions.</div>`; return; }
  const parts = [...new Set(frqs.map(q => q.label))];
  if (!S.tmRsec) S.tmRsec = "all"; if (!S.tmGf) S.tmGf = "todo";
  const subs = d.attempts.filter(a => a.status === "submitted" && (S.tmRsec === "all" || a.section === S.tmRsec));
  const qOf = (a, lab) => frqs.find(x => x.label === (lab || S.tmGq) && (a.qids || []).includes(x.id));   // the version this student got
  const took = lab => subs.filter(a => qOf(a, lab));
  const left = lab => took(lab).filter(a => !a.grades[qOf(a, lab).id]).length;               // still needs the teacher
  const autoN = lab => took(lab).filter(a => (a.grades[qOf(a, lab).id] || {}).auto).length;
  if (!S.tmGq || !parts.includes(S.tmGq)) S.tmGq = parts.find(l => left(l)) || parts[0];      // open on the first part that needs you
  const pq = frqs.filter(x => x.label === S.tmGq), multiV = pq.length > 1;     // this part's versions (A, B, …)
  const q = pq[0];
  const all = took();
  const hash = a => { let h = 7; for (const c of String(a.id) + S.tmGq) h = (h * 31 + c.charCodeAt(0)) % 100003; return h; };
  let list = all.slice().sort(S.tmBlind ? (a, b) => hash(a) - hash(b) : (a, b) => a.section.localeCompare(b.section) || a.last.localeCompare(b.last));
  const num = new Map(list.map((a, i) => [a.id, i + 1]));
  const G = (a, lab) => a.grades[qOf(a, lab).id];
  if (S.tmGf === "todo") list = list.filter(a => !G(a));
  // suggestions, normalized answers and same-answer groups, per (student, part); computed when needed
  const sugC = new Map(), fpC = new Map(), grpC = new Map();
  const sugOf = (a, lab = S.tmGq) => { const k = a.id + "|" + lab; if (!sugC.has(k)) { const qq = qOf(a, lab); sugC.set(k, frqSuggest(qq, a.answers[qq.id])); } return sugC.get(k); };
  const fpOf = (a, lab = S.tmGq) => { const k = a.id + "|" + lab; if (!fpC.has(k)) { const qq = qOf(a, lab); fpC.set(k, frqFp(qq, a.answers[qq.id])); } return fpC.get(k); };
  const sameAs = (a, lab = S.tmGq) => {
    const fa = fpOf(a, lab); if (!fa) return [];
    if (!grpC.has(lab)) { const m = new Map(); for (const x of took(lab)) { const fx = fpOf(x, lab); if (fx) { const k = qOf(x, lab).id + "|" + fx; (m.get(k) || m.set(k, []).get(k)).push(x); } } grpC.set(lab, m); }
    return (grpC.get(lab).get(qOf(a, lab).id + "|" + fa) || []).filter(x => x.id !== a.id);
  };
  const easy = all.filter(a => !G(a) && sugOf(a).allSure);
  const ungr = all.filter(a => !G(a));
  const resp = (a, sg, lab) => {
    const q = qOf(a, lab), fields = (q.spec || {}).fields || [];
    const A = a.answers[q.id] || {}, marks = {};
    sg.els.forEach(e => e.ok && e.ev.forEach(r => (marks[r.f] = marks[r.f] || []).push(r)));
    const hl = (f, txt) => { const rs = (marks[f] || []).slice().sort((x, y) => x.s - y.s); let o = "", p = 0;
      for (const r of rs) { if (r.s < p) continue; o += esc(txt.slice(p, r.s)) + `<mark class="ev">${esc(txt.slice(r.s, r.e))}</mark>`; p = r.e; } return o + esc(txt.slice(p)); };
    const numOk = f => { const e = sg.els.find(e => e.check && ((e.check.num && e.check.num.f === f) || (e.check.set && e.check.set.fs.includes(f))
        || (e.check.all && e.check.all.some(c => c.num && c.num.f === f)))); if (!e) return "";
      if (e.check.all) { const c = e.check.all.find(c => c.num && c.num.f === f).num, v = frqNum(A[f]); return v != null && v >= c.min - 1e-9 && v <= c.max + 1e-9 ? "ok" : "no"; }
      if (e.check.set) { const v = frqNum(A[f]); return v != null && e.check.set.v.some(x => Math.abs(x - v) <= (e.check.set.tol || 0) + 1e-9) ? "ok" : "no"; }
      return e.ok ? "ok" : "no"; };
    if (sg.blank) return `<span class="blank">Left blank</span>`;
    return fields.map(f => {
      if (f.type === "text" || f.type === "lines") return `<div class="fl">${esc(f.label || (f.type === "lines" ? "Work" : ""))}</div><div class="tx">${A[f.id] ? hl(f.id, A[f.id]) : `<span class="blank">blank</span>`}</div>`;
      if (f.type === "nums") { const findSet = ch => !ch ? null : ch.set && ch.set.f === f.id ? ch : [...(ch.all || []), ...(ch.any || [])].map(findSet).find(Boolean) || null;
        const sc = sg.els.map(e => findSet(e.check)).find(Boolean), vals = String(A[f.id] || "").split(",").map(t => t.trim()).filter(Boolean);
        return `<div class="fl">${esc(f.label || "")}</div>${vals.length ? `<div class="row" style="gap:4px">${vals.map(t => { const v = frqNum(t), ok = sc && v != null && sc.set.v.some(x => Math.abs(x - v) <= (sc.set.tol || 0) + 1e-9);
          return `<span class="nv ${sc ? (ok ? "ok" : "no") : ""}">${esc(t)}</span>`; }).join(`<span class="mutedtxt">or</span>`)}</div>` : `<span class="blank">blank</span>`}`; }
      if (f.type === "num") return `<div class="fl">${esc(f.label || "")}</div>${A[f.id] ? `<span class="nv ${numOk(f.id)}">${hl(f.id, A[f.id])}</span> ${esc(f.suffix || "")}` : `<span class="blank">blank</span>`}`;
      if (f.type === "checks") { const sel = String(A[f.id] || "").split(", ").filter(Boolean), keyOn = (f.options || []).filter(o => sg.els.some(e => e.check && e.check.has && e.check.has.f === f.id && e.check.has.v === o));
        const hasKey = sg.els.some(e => e.check && (e.check.has || e.check.lacks));
        return `<div class="fl">${esc(f.label || "")}</div>${sel.length ? `<div class="row" style="gap:4px">${(f.options || []).filter(o => sel.includes(o)).map(o => `<span class="nv ${hasKey ? (keyOn.includes(o) ? "ok" : "no") : ""}">${esc(o)}</span>`).join("")}</div>` : `<span class="blank">none checked</span>`}`; }
      if (f.type === "choice") return `<div class="fl">${esc(f.label || "")}</div>${A[f.id] ? `<span class="nv">${esc(A[f.id])}</span>` : `<span class="blank">none picked</span>`}`;
      if (f.type === "table") return `<div class="fl">Table</div><table class="grid" style="border-collapse:collapse"><tr>${(f.head || []).map(h => `<th style="border:1px solid #B9C9D6;padding:3px 10px;background:var(--blue-lt)">${esc(h)}</th>`).join("")}</tr>
        <tr><th style="border:1px solid #B9C9D6;padding:3px 10px">${esc(f.label || "")}</th>${(f.ids || []).map(id => `<td style="border:1px solid #B9C9D6;padding:3px 10px"><span class="nv ${numOk(id)}">${esc(A[id] || "—")}</span></td>`).join("")}</tr></table>`;
      return "";
    }).join("");
  };
  const why = { auto: "✓ auto-checked", found: "✓? found it — glance at the highlight", miss: "✗ answer box doesn't match", nf: "? didn't find it — read the work", paper: "📄 check the paper copy", pfound: "✓? answer is right — confirm the work on the paper copy", rule: "👥 same score as everyone with this answer" };
  const card = (a, lab = S.tmGq, byStu = false) => {
    const q = qOf(a, lab), sg = sugOf(a, lab), g = a.grades[q.id], mv = frqs.filter(x => x.label === lab).length > 1;
    const on = e => g ? +(g.elements || {})[e.id] > 0 : e.ok;
    const pts = g ? +g.points : sg.pts;
    return `<div class="gcard ${g ? "done" : ""}" data-att="${a.id}" data-lab="${esc(lab)}"><div class="gh">
        ${byStu ? `<b>Question ${esc(lab)}</b> <span class="mutedtxt">· ${fmtN(q.points)} pt${+q.points === 1 ? "" : "s"}</span>`
          : `<b>${S.tmBlind ? `Response #${num.get(a.id)}` : `${esc(a.last)}, ${esc(a.first)}`}</b>${S.tmBlind ? "" : ` <span class="tag sec">${esc(tmCls(a.section))}</span>`}${a.is_test ? " <span class='mutedtxt'>(test student)</span>" : ""}`}${mv ? ` <span class="tag sec" title="Which version of this question the student got">Version ${esc(q.version)}</span>` : ""}
        <span style="margin-left:auto">${g ? (g.auto ? `<span class="tmst act" title="Scored automatically: every rubric line was checked from an answer box. Change it below if you disagree.">⚡ Auto-scored ${fmtN(g.points)}/${fmtN(q.points)}</span>` : `<span class="tmst sub">Graded ${fmtN(g.points)}/${fmtN(q.points)}</span>`) : `<span class="tmst ns">Suggested ${fmtN(sg.pts)}/${fmtN(q.points)}</span>`}</span></div>
      ${byStu ? `<details class="gqtext"><summary>Show the question</summary>${q.context || ""}${q.prompt}</details>` : ""}
      <div class="ggrid"><div class="gresp">${resp(a, sg, lab)}</div>
        <div class="grub">${sg.els.map(e => `<label><input type="checkbox" data-el="${esc(e.id)}" data-pts="${e.pts}" ${on(e) ? "checked" : ""}>
            <span><b>${fmtN(e.pts)}</b> · ${esc(e.label)}${sg.blank ? "" : `<span class="why ${e.st}">${why[e.st]}</span>`}</span></label>`).join("")}
          <div class="gfoot"><input class="gp" type="number" min="0" max="${q.points}" step="0.5" value="${fmtN(pts)}" aria-label="Points"> / ${fmtN(q.points)}
            <input class="gc" type="text" maxlength="300" placeholder="Comment (optional)" value="${esc(g ? g.comment || "" : "")}">
            <button class="btn sm" data-ok>${g ? "Update" : "Confirm"}</button>${g ? `<button class="btn alt sm" data-clear title="Mark as not graded">Undo</button>` : ""}</div>
          ${!S.tmGd.rulesOn || sg.blank ? "" : sg.rule ? `<div class="gsame">👥 Everyone with this answer gets <b>${fmtN(sg.rule.pts)}/${fmtN(q.points)}</b> (${sameAs(a, lab).length + 1} student${sameAs(a, lab).length ? "s" : ""})${g && !g.auto && +g.points !== +sg.rule.pts ? `, but you gave this student ${fmtN(g.points)} yourself, so theirs stays` : ""}. <button class="linkbtn2" data-unrule>Stop</button></div>`
            : sameAs(a, lab).length ? `<div class="gsame"><button class="btn alt sm" data-same title="Give this score to every student who typed the same answer, now and later">👥 Same score for ${sameAs(a, lab).length} other${sameAs(a, lab).length === 1 ? "" : "s"} with this answer</button></div>` : ""}</div></div></div>`;
  };
  const graded = all.filter(a => G(a)).length;
  // ---- By student: one student's whole test, in order
  const byStu = S.tmGview === "student";
  const stus = subs.slice().sort((a, b) => a.section.localeCompare(b.section) || a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
  if (byStu && !stus.find(x => x.id === S.tmGstu)) S.tmGstu = stus.length ? stus[0].id : null;
  const sa = byStu ? stus.find(x => x.id === S.tmGstu) : null, six = stus.indexOf(sa);
  const mcCard = (a, q) => {
    const v = a.answers[q.id], ok = tmRight(a, q), blank = v == null || v === "";
    const ch = q.kind === "mc" ? (q.choices || []).find(c => c.id === v) : null, key = q.kind === "mc" ? (q.choices || []).find(c => c.id === (q.answer || {}).id) : null;
    return `<div class="gcard done"><div class="gh"><b>Question ${esc(q.label || q.sort)}</b> <span class="mutedtxt">· ${q.kind === "mc" ? "multiple choice" : "number"} · ${fmtN(q.points)} pt${+q.points === 1 ? "" : "s"} · scored from the key</span>
        <span style="margin-left:auto"><span class="tmst ${ok ? "sub" : "ns"}" style="${ok ? "" : "background:#FDECEC;color:#B71C1C"}">${ok ? "✓" : "✗"} ${fmtN(ok ? q.points : 0)}/${fmtN(q.points)}</span></span></div>
      <details class="gqtext"><summary>Show the question</summary>${q.context || ""}${q.prompt}</details>
      <div style="padding:10px 14px">${blank ? `<span class="blank">No answer</span>` : q.kind === "mc"
        ? `<span class="fl">Chose</span> <span class="nv ${ok ? "ok" : "no"}"><b>${esc(v)}</b></span> ${ch ? ch.html : ""}${ok ? "" : `<div class="mutedtxt" style="margin-top:4px">Key: <b>${esc((q.answer || {}).id)}</b> ${key ? key.html : ""}</div>`}`
        : `<span class="nv ${ok ? "ok" : "no"}">${esc(v)}</span>${ok ? "" : ` <span class="mutedtxt">· key ${esc(tmNumKey(q))}</span>`}`}</div></div>`;
  };
  let stuHtml = "";
  if (byStu) {
    if (!sa) stuHtml = `<div class="card mutedtxt">No submitted tests${S.tmRsec === "all" ? "" : " in this class"} yet.</div>`;
    else {
      const qsA = d.questions.filter(x => !x.removed && (sa.qids || []).includes(x.id)).sort((x, y) => x.sort - y.sort || String(x.label).localeCompare(String(y.label)));
      const got = qsA.reduce((p, x) => p + (x.kind === "frq" ? (sa.grades[x.id] ? +sa.grades[x.id].points : 0) : tmRight(sa, x) ? +x.points : 0), 0);
      const poss = qsA.reduce((p, x) => p + +x.points, 0), todo = qsA.filter(x => x.kind === "frq" && !sa.grades[x.id]).length;
      stuHtml = `<div class="card"><div class="row" style="justify-content:space-between">
          <div class="row"><button class="btn alt sm" id="gsprev" ${six > 0 ? "" : "disabled"} title="Previous student">◀</button>
            <select id="gstu">${stus.map(x => `<option value="${x.id}" ${x.id === sa.id ? "selected" : ""}>${esc(x.last)}, ${esc(x.first)}${S.tmRsec === "all" ? ` · ${esc(tmCls(x.section))}` : ""}${x.pending ? ` · ${x.pending} to grade` : ""}</option>`).join("")}</select>
            <button class="btn alt sm" id="gsnext" ${six < stus.length - 1 ? "" : "disabled"} title="Next student">▶</button>
            <span class="mutedtxt">${six + 1} of ${stus.length}</span></div>
          <div><b style="font-size:1.15rem">${fmtN(got)} / ${fmtN(poss)}</b> <span class="mutedtxt">(${r1(100 * got / Math.max(1, poss))}%)</span>
            ${todo ? ` <span class="tmst ns" style="background:#FFF1E6;color:#B34A00">${todo} part${todo === 1 ? "" : "s"} to grade</span>` : ` <span class="tmst sub">All graded</span>`}</div></div>
        <p class="mutedtxt" style="margin:8px 0 0;font-size:.88rem">${esc(sa.first)}'s whole test in order. Grade any free-response part right here; multiple choice is scored from the key (change the key on the Results tab).</p></div>
        <div id="glist">${qsA.map(x => x.kind === "frq" ? card(sa, x.label, true) : mcCard(sa, x)).join("")}</div>`;
    }
  }
  body.innerHTML = `
    <div class="card rtools"><div class="rrow" style="margin-top:0"><span class="rlab">View</span><div class="chips">
        <button class="tmchip ${byStu ? "" : "on"}" data-gv="question">By question</button><button class="tmchip ${byStu ? "on" : ""}" data-gv="student">By student</button></div>
        <span class="mutedtxt" style="font-size:.85rem">${byStu ? "One student's whole test, every answer in order." : "One part at a time, every student's answer."}</span></div>
      ${byStu ? "" : `<div class="rrow" style="align-items:flex-start"><span class="rlab">Part</span><div class="gpart">
      ${[...new Set(parts.map(l => l.split("(")[0]))].map(fq => `<div class="gfrq">${parts.some(l => l.split("(")[0] === fq && l.includes("(")) ? `<b>#${esc(fq)}</b>` : ""}${parts.filter(l => l.split("(")[0] === fq).map(lab => {
        const tk = took(lab), lf = left(lab), au = autoN(lab), done = !lf && tk.length, allAuto = done && au === tk.length;
        return `<button data-gq="${esc(lab)}" class="${lab === S.tmGq ? "on" : ""} ${done ? "done" : ""} ${allAuto ? "auto" : ""}" title="${tk.length - lf} of ${tk.length} scored${au ? ` (${au} automatically)` : ""}">${esc(lab.includes("(") ? "(" + lab.split("(")[1] : "#" + lab)} <small>${allAuto ? "⚡" : done ? "✓" : `${lf} left`}</small></button>`; }).join("")}</div>`).join("")}</div></div>
      <div class="rrow"><span class="rlab"></span><span class="mutedtxt" style="font-size:.85rem">⚡ = scored automatically (check boxes, number boxes, solutions, factored and simplified expressions, blanks). Parts with work or explanations wait for you. Click a part to review or change anything.</span></div>`}
      <div class="rrow"><span class="rlab">Class</span><div class="chips">
        <button class="tmchip ${S.tmRsec === "all" ? "on" : ""}" data-rsec="all">All</button>
        ${t.windows.map(w => `<button class="tmchip ${S.tmRsec === w.section ? "on" : ""}" data-rsec="${esc(w.section)}">${esc(w.label)}</button>`).join("")}</div>
        ${byStu ? "" : `<span class="rlab" style="margin-left:12px">Show</span><div class="chips">
        <button class="tmchip ${S.tmGf === "todo" ? "on" : ""}" data-gf="todo">Not graded</button><button class="tmchip ${S.tmGf === "all" ? "on" : ""}" data-gf="all">All</button></div>
        <label style="margin-left:12px;display:flex;gap:6px;align-items:center"><input type="checkbox" id="gblind" ${S.tmBlind ? "checked" : ""}> Hide names</label>`}</div></div>
    ${byStu ? stuHtml : `<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start">
      <div style="flex:1;min-width:260px"><h2 style="margin:0 0 4px">Question ${esc(q.label)} <span class="mutedtxt" style="font-size:.9rem">· ${fmtN(q.points)} point${+q.points === 1 ? "" : "s"} · ${graded}/${all.length} graded</span></h2>
        ${multiV ? pq.map(x => `<details style="font-size:.95rem;margin:4px 0"><summary><b>Version ${esc(x.version)}</b> <span class="mutedtxt">(${all.filter(a => qOf(a).id === x.id).length} students)</span></summary>${x.context || ""}<div>${x.prompt}</div></details>`).join("")
          : `<div style="font-size:.95rem">${q.prompt}</div>`}</div>
      <div class="row" style="gap:6px">${easy.length ? `<button class="btn" id="gacc" title="Only responses where every rubric line was checked from an answer box (green ✓ / red ✗), with nothing to read">✓ Accept ${easy.length} clear-cut suggestion${easy.length === 1 ? "" : "s"}</button>` : ""}
        ${ungr.length > easy.length ? `<button class="btn alt" id="gaccall" title="Confirms the suggested score for every response not graded yet. Read the yellow highlights first.">Accept all ${ungr.length} suggestions</button>` : ""}</div></div>
      <p class="mutedtxt" style="margin:8px 0 0;font-size:.88rem">${autoN() ? `<b>${autoN()} answer${autoN() === 1 ? " was" : "s were"} scored automatically</b>${S.tmGf === "todo" ? " and are hidden here (click <b>All</b> to see them)" : ""}. ` : ""}<b style="color:#2E7D32">✓ auto</b> = checked from an answer box. <b style="color:#B34A00">✓? found</b> = matching work spotted (highlighted in yellow). <b style="color:#7A8A99">? didn't find</b> = read it yourself; students say things many ways. Lines marked ✓? or ? count only when you confirm.</p></div>
    <div id="glist">${list.map(a => card(a)).join("") || `<div class="card mutedtxt">${all.length ? "Everything here is graded. ✓ Click <b>All</b> to review." : "No submitted responses yet."}</div>`}</div>`}`;
  body.querySelectorAll("[data-gv]").forEach(b => b.onclick = () => { S.tmGview = b.dataset.gv; tmGradeDraw(t); window.scrollTo(0, 0); });
  const gs = document.getElementById("gstu"); if (gs) gs.onchange = () => { S.tmGstu = +gs.value; tmGradeDraw(t); window.scrollTo(0, 0); };
  const gsp = document.getElementById("gsprev"); if (gsp) gsp.onclick = () => { S.tmGstu = stus[six - 1].id; tmGradeDraw(t); window.scrollTo(0, 0); };
  const gsn = document.getElementById("gsnext"); if (gsn) gsn.onclick = () => { S.tmGstu = stus[six + 1].id; tmGradeDraw(t); window.scrollTo(0, 0); };
  body.querySelectorAll("[data-gq]").forEach(b => b.onclick = () => { S.tmGq = b.dataset.gq; tmGradeDraw(t); window.scrollTo(0, 0); });
  body.querySelectorAll("[data-rsec]").forEach(b => b.onclick = () => { S.tmRsec = b.dataset.rsec; tmGradeDraw(t); });
  body.querySelectorAll("[data-gf]").forEach(b => b.onclick = () => { S.tmGf = b.dataset.gf; tmGradeDraw(t); });
  const gbl = document.getElementById("gblind"); if (gbl) gbl.onchange = e => { S.tmBlind = e.target.checked; tmGradeDraw(t); };
  const save = async (a, els, pts, cm, lab = S.tmGq) => {
    const q = qOf(a, lab);
    await rpc("tm_teacher_grade", { p_token: S.tok, p_attempt: a.id, p_q: q.id, p_elements: els == null ? null : JSON.stringify(els), p_points: pts, p_comment: cm });
    if (pts == null) delete a.grades[q.id]; else a.grades[q.id] = { elements: els, points: pts, comment: cm, at: new Date().toISOString() };
    a.pending = frqs.filter(x => (a.qids || []).includes(x.id) && !a.grades[x.id]).length;
  };
  const acceptAll = async (btn, who, msg) => {
    if (!confirm(msg)) return;
    btn.disabled = true;
    try { for (const a of who) { const sg = sugOf(a); await save(a, Object.fromEntries(sg.els.map(e => [e.id, e.ok ? +e.pts : 0])), sg.pts, ""); } }
    catch (e) { tmAlert(e.message); }
    tmGradeDraw(t);
  };
  const ga = document.getElementById("gacc");
  if (ga) ga.onclick = () => acceptAll(ga, easy, `Give ${easy.length} student${easy.length === 1 ? "" : "s"} the suggested score on ${q.label}? These are the ones checked entirely from answer boxes. You can still change any of them.`);
  const gb = document.getElementById("gaccall");
  if (gb) gb.onclick = () => acceptAll(gb, ungr, `Give all ${ungr.length} ungraded students the suggested score on ${q.label}?\n\nSome suggestions come from spotting work in their writing, and "didn't find it" lines count as 0, so a student who explained it in their own words could be shorted. You can change any score afterward.`);
  document.getElementById("glist").querySelectorAll(".gcard[data-lab]").forEach(c => {
    const lab = c.dataset.lab, a = subs.find(x => x.id === +c.dataset.att), q = qOf(a, lab), gp = c.querySelector(".gp");
    const elsNow = () => Object.fromEntries([...c.querySelectorAll("[data-el]")].map(x => [x.dataset.el, x.checked ? +x.dataset.pts : 0]));
    c.querySelectorAll("[data-el]").forEach(x => x.onchange = () => { gp.value = fmtN(Object.values(elsNow()).reduce((p, v) => p + v, 0)); });
    c.querySelector("[data-ok]").onclick = async () => {
      const pts = +gp.value; if (isNaN(pts) || pts < 0 || pts > q.points) return tmAlert(`Points must be between 0 and ${fmtN(q.points)}.`);
      const y = window.scrollY;
      try { await save(a, elsNow(), pts, c.querySelector(".gc").value.trim(), lab); } catch (e) { return tmAlert(e.message); }
      tmGradeDraw(t); window.scrollTo(0, y);
    };
    const sb = c.querySelector("[data-same]");
    if (sb) sb.onclick = async () => {
      const pts = +gp.value; if (isNaN(pts) || pts < 0 || pts > q.points) return tmAlert(`Points must be between 0 and ${fmtN(q.points)}.`);
      const qa = q, others = sameAs(a, lab), hand = others.filter(x => G(x, lab) && !G(x, lab).auto), el = elsNow();
      if (!confirm(`Give everyone who typed this answer ${fmtN(pts)}/${fmtN(qa.points)} on ${q.label}?\n\nThat's ${others.length} other student${others.length === 1 ? "" : "s"} now, and anyone who submits this answer later is scored the same way automatically. (Spacing, capital letters and the order of solutions don't matter.)`)) return;
      const alsoHand = hand.length ? confirm(`${hand.length} of them you already graded yourself (${hand.map(x => S.tmBlind ? "#" + num.get(x.id) : x.first + " " + x.last).join(", ")}).\n\nOK = change their scores to ${fmtN(pts)} too\nCancel = keep the grades you gave them`) : false;
      const y = window.scrollY; sb.disabled = true; sb.textContent = "Saving…";
      try {
        await rpc("tm_teacher_rule", { p_token: S.tok, p_q: qa.id, p_fp: fpOf(a, lab), p_el: JSON.stringify(el), p_pts: pts });
        await save(a, el, pts, c.querySelector(".gc").value.trim(), lab);
        if (alsoHand) for (const x of hand) await save(x, el, pts, (G(x, lab) || {}).comment || "", lab);
      } catch (e) { tmAlert(e.message); }
      await tmGrade(t); window.scrollTo(0, y);
      toast(`Everyone with this answer now has ${fmtN(pts)}/${fmtN(qa.points)}.`, true);
    };
    const ur = c.querySelector("[data-unrule]");
    if (ur) ur.onclick = async () => {
      if (!confirm("Stop giving everyone with this answer the same score? Students scored by it go back to the usual automatic check (or to your list to grade). Grades you gave by hand stay.")) return;
      const y = window.scrollY;
      try { await rpc("tm_teacher_rule", { p_token: S.tok, p_q: q.id, p_fp: fpOf(a, lab), p_el: null, p_pts: null }); } catch (e) { return tmAlert(e.message); }
      await tmGrade(t); window.scrollTo(0, y);
    };
    const un = c.querySelector("[data-clear]"); if (un) un.onclick = async () => { const y = window.scrollY;
      try { await save(a, null, null, null, lab); } catch (e) { return tmAlert(e.message); } tmGradeDraw(t); window.scrollTo(0, y); };
  });
}

// ---- Questions: every slot with its versions side by side, key highlighted. Edit wording, points, rubric lines; remove (throw out) questions.
async function tmQuestions(t) {
  const body = document.getElementById("tmbody"); body.innerHTML = `<div class="card mutedtxt">Loading…</div>`;
  let d; try { d = await tmAutoGrade(t, tmNormR(await rpc("tm_teacher_results", { p_token: S.tok, p_test: t.id }))); } catch (e) { body.innerHTML = `<div class="card err">${esc(e.message)}</div>`; return; }
  S.tmQd = d; tmQuestionsDraw(t);
}
function tmQuestionsDraw(t) {
  const d = S.tmQd, body = document.getElementById("tmbody"); if (!body) return;
  const Q = d.questions, vers = [...new Set(Q.map(q => q.version))].sort();
  const slots = [...new Set(Q.map(q => q.sort))].sort((a, b) => a - b);
  const took = q => d.attempts.filter(a => (a.qids || []).includes(q.id)).length;
  const firstInGrp = q => !Q.some(x => x.grp && x.grp === q.grp && x.version === q.version && x.sort < q.sort && x.context === q.context);
  const head = q => `<div class="vh">Version ${esc(q.version)} · ${fmtN(q.points)} pt${+q.points === 1 ? "" : "s"}
      ${q.removed ? `<span class="rmtag">Removed</span>` : q.edited_at ? `<span class="edtag" title="Edited ${esc(new Date(q.edited_at).toLocaleString())}">edited</span>` : ""}
      <span class="qact">${q.removed ? `<button class="btn alt sm" data-qrestore="${esc(q.id)}">↩ Restore</button>`
        : `<button class="btn alt sm" data-qedit="${esc(q.id)}">✏️ Edit</button><button class="btn warn sm" data-qrm="${esc(q.id)}">🚫 Remove</button>`}</span></div>`;
  const frqCard = q => `<div class="tmq ${q.removed ? "rm" : ""}" data-card="${esc(q.id)}">${head(q)}
      ${q.context && firstInGrp(q) ? `<div class="ctx">${q.context}</div>` : ""}<div>${q.prompt}</div>
      <p style="margin:8px 0 2px"><b>Answer boxes:</b> ${((q.spec || {}).fields || []).map(f => esc(f.label || (f.type === "table" ? "table " + (f.head || []).join(" ") : f.id))).join(" · ")}</p>
      <b>Rubric</b><ol>${((q.answer || {}).elements || []).map(e => `<li class="key"><b>${fmtN(e.pts)}</b><span>${esc(e.label)}</span></li>`).join("")}</ol></div>`;
  const card = q => q ? `<div class="tmq ${q.removed ? "rm" : ""}" data-card="${esc(q.id)}">${head(q)}
      ${q.context ? `<div class="ctx">${q.context}</div>` : ""}<div>${q.prompt}</div>
      ${q.kind === "mc" ? `<ol>${q.choices.map(c => `<li class="${c.id === (q.answer || {}).id ? "key" : ""}"><b>${esc(c.id)}</b><span>${c.html}</span>${c.id === (q.answer || {}).id ? " ✓" : ""}</li>`).join("")}</ol>`
        : `<p style="margin:8px 0 0"><b>Answer:</b> <span class="numkey">${esc(tmNumKey(q))}</span> ${esc(q.suffix || "")}</p>`}</div>` : `<div class="tmq mutedtxt">No version here.</div>`;
  const slotRm = list => { const live = list.filter(q => !q.removed); return list.length > 1 && live.length > 1 ? `<button class="btn warn sm" data-qrmall="${esc(live.map(q => q.id).join(","))}">🚫 Remove all versions</button>` : ""; };
  const nRm = Q.filter(q => q.removed).length;
  body.innerHTML = `<div class="card"><p style="margin:0 0 6px">${vers.length > 1
      ? `Each question slot has a Version ${vers.join(" and ")}. With <b>Mixed</b> (Live tab), each student gets a random version of every slot, and questions that share a table or setup switch together. Students see choices in shuffled order; letters here are the key's letters.`
      : "These are the questions students see, with the key highlighted. Students see choices in shuffled order."}</p>
      <p style="margin:0" class="mutedtxt"><b>✏️ Edit</b> to fix wording, choices, the key, points, or FRQ rubric lines. <b>🚫 Remove</b> throws a question out: students stop seeing it, it no longer counts toward anyone's score or the points possible, and answers are kept so you can restore it.
      Students already in the test see an edit the next time they open that question.${nRm ? ` <b>${nRm} removed.</b>` : ""}</p></div>
    ${slots.map(n => { const fv = Q.filter(q => q.sort === n && q.kind === "frq").sort((a, b) => a.version.localeCompare(b.version));
      if (fv.length) return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0 0 10px">Free Response ${esc(fv[0].label)}</h2>${slotRm(fv)}</div><div class="tmqgrid" style="--nv:${fv.length}">${fv.map(frqCard).join("")}</div></div>`;
      const mv = vers.map(v => Q.find(q => q.sort === n && q.version === v));
      return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0 0 10px">Question ${esc((mv.find(Boolean) || {}).label || n)}</h2>${slotRm(mv.filter(Boolean))}</div>
      <div class="tmqgrid" style="--nv:${vers.length}">${mv.map(card).join("")}</div></div>`; }).join("")}`;
  const edit = async (id, changes) => { await rpc("tm_teacher_edit", { p_token: S.tok, p_q: id, p_changes: JSON.stringify(changes) }); };
  const reload = async () => { const y = window.scrollY; await renderTests(); window.scrollTo(0, y); };     // also refreshes the test's question count and points
  const rmMsg = list => { const n = list.reduce((p, q) => p + took(q), 0);
    return `Remove ${list.length > 1 ? "all versions of " : ""}${list[0].kind === "frq" ? "Free Response " + list[0].label : "Question " + (list[0].label || list[0].sort)}${list.length === 1 && vers.length > 1 ? ` (Version ${list[0].version})` : ""} from the test?\n\n`
      + `Students won't see it${n ? `, and it won't count for the ${n} student${n === 1 ? "" : "s"} who already got it` : ""}. Their answers are kept, and you can restore it anytime.`; };
  body.querySelectorAll("[data-qrm]").forEach(b => b.onclick = async () => { const q = Q.find(x => x.id === b.dataset.qrm);
    if (!confirm(rmMsg([q]))) return; try { await edit(q.id, { removed: true }); await reload(); } catch (e) { tmAlert(e.message); } });
  body.querySelectorAll("[data-qrmall]").forEach(b => b.onclick = async () => { const list = b.dataset.qrmall.split(",").map(id => Q.find(x => x.id === id));
    if (!confirm(rmMsg(list))) return; try { for (const q of list) await edit(q.id, { removed: true }); await reload(); } catch (e) { tmAlert(e.message); } });
  body.querySelectorAll("[data-qrestore]").forEach(b => b.onclick = async () => { try { await edit(b.dataset.qrestore, { removed: false }); await reload(); } catch (e) { tmAlert(e.message); } });
  body.querySelectorAll("[data-qedit]").forEach(b => b.onclick = () => tmEditCard(t, Q.find(x => x.id === b.dataset.qedit), Q, edit, reload));
}
// Turn one question card into an editor (click-and-type; pictures and tables stay in place)
function tmEditCard(t, q, Q, edit, reload) {
  const el = document.querySelector(`[data-card="${CSS.escape(q.id)}"]`); if (!el) return;
  const shares = q.context ? Q.filter(x => x.id !== q.id && x.version === q.version && x.context === q.context && (x.grp || x.id) === (q.grp || q.id)) : [];
  const els = ((q.answer || {}).elements || []);
  el.classList.add("editing");
  el.innerHTML = `<div class="vh">Editing Version ${esc(q.version)}${q.kind === "frq" ? ` · Free Response ${esc(q.label)}` : ` · Question ${esc(q.label || q.sort)}`}</div>
    ${q.context ? `<div class="edl">Shared setup${shares.length ? ` <span style="text-transform:none;font-weight:600">(also used by ${shares.length} other question${shares.length === 1 ? "" : "s"}; editing it changes all of them)</span>` : ""}</div>
      <div contenteditable="true" class="ctx" id="ed_ctx">${q.context}</div>` : ""}
    <div class="edl">Question</div><div contenteditable="true" id="ed_prompt">${q.prompt}</div>
    ${q.kind === "mc" ? `<div class="edl">Choices <span style="text-transform:none;font-weight:600">(select the correct answer)</span></div>
      ${q.choices.map(c => `<div class="edch"><label><input type="radio" name="ed_key" value="${esc(c.id)}" ${c.id === (q.answer || {}).id ? "checked" : ""}> ${esc(c.id)}</label><div contenteditable="true" data-edc="${esc(c.id)}">${c.html}</div></div>`).join("")}
      <div class="edl">Points</div><input type="number" id="ed_pts" min="0.5" max="50" step="0.5" value="${fmtN(q.points)}" style="width:80px">`
    : q.kind === "frq" ? `<div class="edl">Rubric lines <span style="text-transform:none;font-weight:600">(points for the part = their total; the auto-check behind each line stays the same)</span></div>
      ${els.map(e => `<div class="edrub"><input type="number" min="0" max="20" step="0.5" data-erp="${esc(e.id)}" value="${fmtN(e.pts)}" aria-label="Points"><input type="text" maxlength="300" data-erl="${esc(e.id)}" value="${esc(e.label)}" aria-label="Rubric line"></div>`).join("")}`
    : `<div class="edl">Accepted answer <span style="text-transform:none;font-weight:600">(separate more than one with "or")</span></div>
      <div class="row"><input type="text" id="ed_num" value="${esc((Array.isArray((q.answer || {}).v) ? q.answer.v : [(q.answer || {}).v]).join(" or "))}" style="width:180px">
        <label class="mutedtxt">± <input type="number" id="ed_tol" min="0" step="any" value="${+(q.answer || {}).tol || 0}" style="width:80px"></label></div>
      <div class="edl">Points</div><input type="number" id="ed_pts" min="0.5" max="50" step="0.5" value="${fmtN(q.points)}" style="width:80px">`}
    <div class="edfoot"><button class="btn" id="ed_save">Save changes</button><button class="btn alt" id="ed_cancel">Cancel</button>
      <span class="mutedtxt" style="font-size:.82rem">Tip: paste plain text; drag a picture out by mistake? Cancel undoes everything.</span></div>`;
  el.querySelectorAll("[contenteditable]").forEach(ce => ce.addEventListener("paste", e => { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text/plain")); }));
  el.querySelector("#ed_prompt").focus();
  el.querySelector("#ed_cancel").onclick = () => tmQuestionsDraw(t);
  el.querySelector("#ed_save").onclick = async () => {
    const ch = {}, clean = h => h.replace(/<br\s*\/?>\s*$/i, "").trim();
    const pr = clean(el.querySelector("#ed_prompt").innerHTML); if (pr !== q.prompt) ch.prompt = pr;
    const cx = el.querySelector("#ed_ctx"); if (cx && clean(cx.innerHTML) !== q.context) ch.context = clean(cx.innerHTML);
    if (q.kind === "mc") {
      const cs = q.choices.map(c => ({ id: c.id, html: clean(el.querySelector(`[data-edc="${CSS.escape(c.id)}"]`).innerHTML) }));
      if (cs.some((c, k) => c.html !== q.choices[k].html)) ch.choices = cs;
    }
    if (q.kind === "frq") {
      const ne = els.map(e => ({ id: e.id, label: el.querySelector(`[data-erl="${CSS.escape(e.id)}"]`).value.trim(), pts: +el.querySelector(`[data-erp="${CSS.escape(e.id)}"]`).value }));
      if (ne.some(e => isNaN(e.pts) || e.pts < 0)) return tmAlert("Rubric points must be 0 or more.");
      if (ne.some((e, k) => e.label !== els[k].label || e.pts !== +els[k].pts)) ch.elements = ne;
    } else { const p = +el.querySelector("#ed_pts").value; if (!(p > 0)) return tmAlert("Points must be more than 0."); if (p !== +q.points) ch.points = p; }
    let key = q.kind === "mc" ? (el.querySelector("[name=ed_key]:checked") || {}).value : null;
    let keyChanged = key && key !== (q.answer || {}).id, keyJson = keyChanged ? { id: key } : null;
    if (q.kind === "numeric") {
      const vs = el.querySelector("#ed_num").value.split(/\s*(?:or|,|;)\s*/i).filter(Boolean).map(x => { const m = x.replace(/−/g, "-").match(/^(-?\d*\.?\d+)(?:\s*\/\s*(-?\d*\.?\d+))?$/); return m ? (m[2] ? +m[1] / +m[2] : +m[1]) : NaN; });
      const tol = +el.querySelector("#ed_tol").value || 0;
      if (!vs.length || vs.some(isNaN)) return tmAlert("Type the answer as a number (fractions like 3/4 are fine).");
      const nk = { v: vs.length === 1 ? vs[0] : vs, ...(tol ? { tol } : {}) };
      if (JSON.stringify(nk) !== JSON.stringify({ v: (q.answer || {}).v, ...(+(q.answer || {}).tol ? { tol: +q.answer.tol } : {}) })) { keyChanged = true; keyJson = nk; }
    }
    if (!Object.keys(ch).length && !keyChanged) return tmQuestionsDraw(t);
    if ((keyChanged || ch.points || ch.elements) && !confirm("Scores for students who already took this question will update to match. Continue?")) return;
    const b = el.querySelector("#ed_save"); b.disabled = true; b.textContent = "Saving…";
    try { if (Object.keys(ch).length) await edit(q.id, ch);
          if (keyChanged) await rpc("tm_teacher_key", { p_token: S.tok, p_q: q.id, p_answer: keyJson });
          await reload(); tmAlert("Saved.", true); }
    catch (e) { b.disabled = false; b.textContent = "Save changes"; tmAlert(e.message); }
  };
}

// ---- Settings
const ROMAN_T = ["", "I", "II", "III", "IV", "V"];
// Desmos by section: calc_parts null = every section follows `calculator`
function tmCalcOn(t, part) { return Array.isArray(t.calc_parts) ? t.calc_parts.includes(part) : !!t.calculator; }
function tmCalcNote(t) {
  if (!Array.isArray(t.calc_parts) || (t.parts || 1) < 2) return t.calculator ? " · Desmos on" : "";
  const on = [...Array(t.parts).keys()].map(k => k + 1).filter(p => tmCalcOn(t, p));
  return on.length ? ` · Desmos in Section ${on.map(p => ROMAN_T[p]).join(", ")}` : "";
}
function tmSettings(t) {
  document.getElementById("tmbody").innerHTML = `<div class="card" style="max-width:560px">
    <label style="display:block;margin-bottom:10px"><b>Title</b><br><input id="st_title" type="text" value="${esc(t.title)}" style="width:100%"></label>
    ${(() => { const m = tmMeta(t); return `<div class="row" style="gap:12px;margin-bottom:10px;align-items:flex-end">
      <label><b>Unit</b><br><select id="st_unit" style="width:auto"><option value="">None</option>${TM_UNITS.map((n, i) => `<option value="${i + 1}" ${m.unit === i + 1 ? "selected" : ""}>Unit ${i + 1}: ${esc(n)}</option>`).join("")}</select></label>
      <label><b>Type</b><br><select id="st_kind" style="width:auto">${[["test", "Unit test"], ["retest", "Retest"], ["other", "Other (practice, demo…)"]].map(([k, l]) => `<option value="${k}" ${m.kind === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label><b>Semester</b><br><select id="st_term" style="width:auto">${["Fall 2026", "Spring 2027", "Fall 2027", "Spring 2028"].map(x => `<option ${m.term === x ? "selected" : ""}>${x}</option>`).join("")}</select></label></div>
      <p class="mutedtxt" style="margin:-4px 0 12px">Puts the test on the right tile on the Tests page.</p>`; })()}
    <label style="display:block;margin-bottom:10px"><b>Time limit (minutes)</b><br><input id="st_min" type="number" min="1" max="300" value="${t.minutes}" style="width:100px"> <span class="mutedtxt">A class can have its own time on the Live tab.</span></label>
    ${(t.parts || 1) > 1 ? `<div style="margin:8px 0"><b>Desmos calculator</b> <span class="mutedtxt">(by section)</span>${[...Array(t.parts).keys()].map(k => k + 1).map(p =>
      `<label style="display:flex;gap:8px;align-items:center;margin:6px 0 0 4px"><input type="checkbox" data-calcpart="${p}" ${tmCalcOn(t, p) ? "checked" : ""}> Section ${ROMAN_T[p]}: calculator active</label>`).join("")}</div>` : ""}
    ${[["allow_back", "Students can go back to earlier questions"], ...((t.parts || 1) > 1 ? [] : [["calculator", "Desmos calculator available"]]), ["shuffle_questions", "Shuffle question order for each student (questions that share a table or graph stay together)"], ["shuffle_choices", "Shuffle answer-choice order for each student"]]
      .map(([k, l]) => `<label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="st_${k}" ${t[k] ? "checked" : ""}> ${l}</label>`).join("")}
    <p class="mutedtxt">Changes apply to students who start after you save. Anyone already in the test keeps their order and time.</p>
    <button class="btn" id="st_save">Save settings</button></div>`;
  document.getElementById("st_save").onclick = async () => {
    const v = id => document.getElementById(id);
    try { await rpc("tm_teacher_settings", { p_token: S.tok, p_test: t.id, p_settings: { title: v("st_title").value, minutes: +v("st_min").value,
      allow_back: v("st_allow_back").checked, shuffle_questions: v("st_shuffle_questions").checked, shuffle_choices: v("st_shuffle_choices").checked,
      ...((t.parts || 1) > 1 ? { calc_parts: [...document.querySelectorAll("[data-calcpart]")].filter(b => b.checked).map(b => +b.dataset.calcpart) }
                             : { calculator: v("st_calculator").checked, calc_parts: null }) } });
      const m = tmMeta(t), nu = v("st_unit").value ? +v("st_unit").value : null, nk = v("st_kind").value, nt = v("st_term").value;
      if (nu !== m.unit || nk !== m.kind || nt !== m.term) {
        try { await rpc("tm_teacher_test_meta", { p_token: S.tok, p_test: t.id, p_unit: nk === "other" ? null : nu, p_kind: nk, p_term: nt }); }
        catch (e) { tmAlert(/function|does not exist|schema cache/i.test(e.message) ? "Settings saved, but the unit and type need the tests-units.sql update first." : e.message); }
      }
      await tmReloadTests(); tmAlert("Settings saved.", true); renderTests(); } catch (e) { tmAlert(e.message); } };
}