// Teacher "In-Class Review": spinner (random student + released question), presenter view with
// highlight/eliminate, pen/marker/laser annotation, NC Desmos, answer key, and live student confidence.
// Loaded by teacher.html; uses its helpers: S, D(), call(), toast(), esc, EOC.
(function () {
  const WB_MODES = [["off", "Off"], ["blank", "Blank"], ["grid", "Graph paper"], ["axes", "Graph + axes"]], WB_H = 560;
  const R = window.RV = { cls: null, d: null, view: "spin", wb: EOC.store.get("eoc_rv_wb") || "blank", wbH: WB_H, zoom: +(EOC.store.get("eoc_rv_zoom") || 1.35), showKey: false, poll: null,
    tool: "cursor", color: "#D32F2F", hl: "#FFE600", strokes: [], cur: null, undo: [], spinning: false };
  const PENS = ["#1B2733", "#1F6FA8", "#D32F2F", "#2E7D32", "#F56600"], HLS = ["#FFE600", "#7FD3FF", "#FF8AC5", "#9BE68A"];
  const CONF = [["😟", "Not yet", "#C62828"], ["🤔", "Unsure", "#F56600"], ["🙂", "Mostly", "#4B9CD3"], ["😎", "Got it", "#1E8E3E"]];
  let calc;

  const stopPoll = () => { if (R.poll) { clearInterval(R.poll); R.poll = null; } };
  const short = n => { const p = n.split(" "); return p[0] + (p.length > 1 ? " " + p[p.length - 1][0] + "." : ""); };

  window.renderReviewTab = async function () {
    calc = calc || EOC.setupCalc();
    useInk("review");
    stopPoll();
    const cls = D().classes.filter(c => c.active);
    if (!cls.length) { app.innerHTML = `<div class="card">Add a class on <b>Classes & PINs</b> first.</div>`; return; }
    if (!R.cls || !cls.find(c => c.id === R.cls)) R.cls = +(S.cls !== "all" && cls.find(c => c.id === +S.cls) ? S.cls : cls[0].id);
    await load();
    R.view = R.d.phase === "idle" ? "spin" : "present";
    draw();
  };
  window.leaveReviewTab = function () { stopPoll(); setTool("cursor"); R.inkOn = false; document.getElementById("rvtools").style.display = "none"; if (calc) calc.hide(); };

  async function load() { R.d = await call("t_review", { p_class: R.cls }); }
  function draw() { if (S.tab !== "review") return; R.view === "spin" ? drawSpin() : drawPresent(); }

  // ---------------- SPINNER VIEW ----------------
  function remainingStudents() { return R.d.students.filter(s => !s.done); }
  function remainingItems() { const done = new Set(R.d.done_items); return Array.from({ length: 50 }, (_, i) => i + 1).filter(n => !done.has(n)); }
  function drawSpin() {
    stopPoll(); R.inkOn = false; document.getElementById("rvtools").style.display = "none"; calc.hide();
    const d = R.d, rs = remainingStudents(), ri = remainingItems(), done = new Set(d.done_items);
    app.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:6px"><div><h1 style="margin:0">🎡 In-Class Review</h1>
        <p class="sub" style="margin:2px 0 0">Round ${d.cycle} · <b>${rs.length}</b> of ${d.students.length} students left · <b>${ri.length}</b> of 50 questions left</p></div>
        <div class="row"><select id="rvcls">${D().classes.filter(c => c.active).map(c => `<option value="${c.id}" ${c.id === R.cls ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
          <select id="rvreset"><option value="">Reset…</option><option value="students">Reset students (new round)</option><option value="items">Reset questions (all 50 back)</option><option value="all">Reset everything (back to Round 1)</option></select>
          <button class="btn alt" id="rvfull">⛶ Full screen</button></div></div>
      <div class="card" style="text-align:center">
        <div class="wheels"><div><div class="wlab">Student</div><div class="wwrap"><canvas id="wS" width="760" height="760"></canvas><i class="ptr"></i></div></div>
          <div><div class="wlab">Question</div><div class="wwrap"><canvas id="wQ" width="760" height="760"></canvas><i class="ptr"></i></div></div></div>
        <button class="spinbtn" id="spin" ${ri.length && d.students.length ? "" : "disabled"}>SPIN</button>
        <div id="spinmsg" class="mutedtxt" style="margin-top:8px">${!d.students.length ? "Add students to this class first." : !ri.length ? "All 50 questions are done. Use Reset → questions." : rs.length ? "" : "Everyone has had a turn. The next spin starts a new round."}</div>
      </div>
      <div class="grid2c">
        <div class="card"><h2>Students</h2><div class="schips">${d.students.map(s => `<span class="schip ${s.done ? "done" : ""}">${s.done ? "✓ " : ""}${esc(short(s.name))}</span>`).join("") || `<span class="mutedtxt">No students.</span>`}</div></div>
        <div class="card"><h2>Questions <span class="mutedtxt" style="font-weight:500;font-size:.85rem">· click one to show it without spinning</span></h2>
          <div class="qgrid">${Array.from({ length: 50 }, (_, i) => i + 1).map(n => { const c = d.conf[n], it = EOC.relItem(n);
            return `<button data-q="${n}" class="${done.has(n) ? "done" : ""}" title="${it.calc ? "Calculator active" : "Calculator inactive"}${c ? " · " + c.reduce((a, b) => a + b, 0) + " ratings" : ""}">${n}${it.calc ? "" : "<i>🚫</i>"}</button>`; }).join("")}</div>
          <p class="mutedtxt" style="margin-bottom:0">Gray = done. 🚫 = calculator inactive on the EOC.</p></div>
      </div>
      ${d.log.length ? `<div class="card"><h2>Recent</h2>${d.log.slice(0, 12).map(l => `<div class="mutedtxt">${EOC.fmtDT(l.at)} · ${esc(l.name || "—")} · #${l.n} · ${l.action === "done" ? "✅ done" : "↩ put back"}</div>`).join("")}</div>` : ""}`;
    drawWheel("wS", rs.length ? rs.map(s => short(s.name)) : d.students.map(s => short(s.name)), 0);
    drawWheel("wQ", ri.map(String), 0);
    document.getElementById("rvcls").onchange = async e => { R.cls = +e.target.value; await load(); R.view = R.d.phase === "idle" ? "spin" : "present"; draw(); };
    document.getElementById("rvreset").onchange = async e => {
      const w = e.target.value; e.target.value = ""; if (!w) return;
      const msg = { students: "Put every student back in the spinner (start a new round)?", items: "Put all 50 questions back? Student confidence ratings are kept.", all: "Start completely fresh for this class? This goes back to Round 1, puts every student and all 50 questions back, clears the Recent list, and clears students\u2019 submitted answers and confidence ratings." }[w];
      if (!confirm(msg)) return;
      await call("t_review_reset", { p_class: R.cls, p_what: w }, "Reset."); await load(); drawSpin();
    };
    document.getElementById("rvfull").onclick = full;
    document.getElementById("spin").onclick = spin;
    app.querySelectorAll("[data-q]").forEach(b => b.onclick = async () => {
      const n = +b.dataset.q;
      if (!confirm(`Show question ${n} to the class without choosing a student?`)) return;
      await call("t_review_show", { p_class: R.cls, p_item: n }); EOC.relMarks.clear("t", n); R.strokes = []; R.showKey = false;
      await load(); R.view = "present"; draw();
    });
  }
  function full() { const el = document.documentElement; document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen && el.requestFullscreen(); }

  const WCOL = ["#4B9CD3", "#F56600", "#1F6FA8", "#FFB27A", "#7FB9E0", "#B34A00"];
  function drawWheel(id, labels, rot) {
    const cv = document.getElementById(id); if (!cv) return;
    const ctx = cv.getContext("2d"), W = cv.width, c = W / 2, r = c - 10, n = Math.max(1, labels.length), seg = 2 * Math.PI / n;
    ctx.clearRect(0, 0, W, W);
    for (let i = 0; i < n; i++) {
      const a0 = rot + i * seg - Math.PI / 2, a1 = a0 + seg;
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, r, a0, a1); ctx.closePath();
      ctx.fillStyle = labels.length ? WCOL[n > 1 && i === n - 1 && i % 6 === 0 ? 2 : i % 6] : "#D5E0E8"; ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
      if (!labels.length) continue;
      ctx.save(); ctx.translate(c, c); ctx.rotate(a0 + seg / 2); ctx.textAlign = "right"; ctx.textBaseline = "middle";
      const fs = Math.max(14, Math.min(40, seg * r * 0.62, 520 / Math.max(4, labels[i].length)));
      ctx.font = `800 ${fs}px system-ui, Segoe UI, sans-serif`; ctx.fillStyle = "#fff";
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 4;
      ctx.fillText(labels[i], r - 18, 0); ctx.restore();
    }
    ctx.beginPath(); ctx.arc(c, c, 46, 0, 2 * Math.PI); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = "#1B2733"; ctx.stroke();
    ctx.font = "900 34px system-ui"; ctx.fillStyle = "#1B2733"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("BR", c, c + 2);
  }
  function animateWheel(id, labels, idx, ms) {
    return new Promise(res => {
      const n = labels.length, seg = 2 * Math.PI / n;
      const target = -(idx + 0.5) * seg + 2 * Math.PI * (6 + Math.floor(Math.random() * 3)) + (Math.random() - 0.5) * seg * 0.6;
      const t0 = performance.now(), ease = t => 1 - Math.pow(1 - t, 4);
      (function frame(now) {
        const t = Math.min(1, (now - t0) / ms);
        drawWheel(id, labels, target * ease(t));
        t < 1 ? requestAnimationFrame(frame) : res();
      })(t0);
    });
  }
  async function spin() {
    if (R.spinning) return; R.spinning = true;
    const btn = document.getElementById("spin"); btn.disabled = true;
    const before = remainingStudents(), items = remainingItems();
    let r;
    try { r = await call("t_review_spin", { p_class: R.cls }); } catch (e) { R.spinning = false; btn.disabled = false; return; }
    const pool = r.new_round || !before.length ? R.d.students : before, names = pool.map(s => short(s.name));
    const si = Math.max(0, pool.findIndex(s => s.id === r.student)), qi = Math.max(0, items.indexOf(r.item));
    if (r.new_round) document.getElementById("spinmsg").textContent = "🎉 Everyone has had a turn. Starting a new round!";
    await Promise.all([animateWheel("wS", names, si, 4200), animateWheel("wQ", items.map(String), qi, 5000)]);
    document.getElementById("spinmsg").innerHTML = `<span class="landed">🎯 ${esc(pool[si].name)} · Question ${r.item}</span>`;
    EOC.relMarks.clear("t", r.item); R.strokes = []; R.undo = []; R.showKey = false; R.wbH = WB_H;
    await new Promise(res => setTimeout(res, 1300));
    R.spinning = false;
    await load(); R.view = "present"; draw();
  }

  // ---------------- PRESENTER VIEW ----------------
  function drawPresent() {
    const d = R.d, n = d.cur_item, it = EOC.relItem(n), key = d.keys[n];
    if (!n) { R.view = "spin"; return drawSpin(); }
    app.innerHTML = `
      <div class="pbar">
        <div class="pwho">${d.cur_student ? `🎯 <b>${esc(d.cur_student.name)}</b> · ` : ""}Question ${n}</div>
        <div class="row">
          ${d.phase === "spun" ? `<button class="btn" id="pdone">✅ Done</button><button class="btn alt" id="pback" title="Student is absent or can't go: they go back in the spinner and this question stays available">↩ Put back student</button>` : ""}
          ${d.phase === "done" ? `<button class="btn" id="pnext">🎡 Back to spinner</button>` : ""}
          <button class="btn ${d.revealed ? "alt" : ""}" id="pkey" style="${d.revealed ? "" : "background:var(--good)"}">${d.revealed ? "🙈 Hide answer" : "👁 Reveal answer"}</button>
          ${it.calc ? `<button class="btn alt" id="pcalc">📈 Desmos</button>` : ""}
          <button class="btn alt sm" id="porig" title="Teacher only: show the original page from the released PDF">${R.orig ? "📝 Rebuilt view" : "📄 View original"}</button>
          <button class="btn alt sm" id="pzo" title="Smaller">A−</button><button class="btn alt sm" id="pzi" title="Bigger">A+</button>
          <button class="btn alt sm" id="pfull" title="Full screen">⛶</button></div></div>
      <div class="wbbar"><b>🧾 Whiteboard:</b>${WB_MODES.map(([k, l]) => `<button class="wbm ${R.wb === k ? "on" : ""}" data-wb="${k}">${l}</button>`).join("")}</div>
      <div id="pstat"></div>
      <div id="pconf"></div>
      <div id="rvstage" class="stage" style="font-size:${R.zoom}em">${EOC.renderReleased(n, { scope: "t", zoom: R.zoom, reveal: d.revealed && key ? key.ans : null, showCalcButton: false, fillKey: true, original: R.orig })}${wbHtml()}<canvas id="ink"></canvas></div>
      ${R.wb !== "off" ? `<div class="wbmore"><button class="btn alt sm" id="wbless">− Less space</button><button class="btn alt sm" id="wbadd">＋ More space</button></div>` : ""}`;
    EOC.wireReleased(app, n, "t");
    const $ = id => document.getElementById(id);
    if ($("pdone")) $("pdone").onclick = async () => { await call("t_review_act", { p_class: R.cls, p_action: "done" }); await load(); drawPresent(); };
    if ($("pback")) $("pback").onclick = async () => {
      if (!confirm(`Put ${d.cur_student ? d.cur_student.name : "this student"} back in the spinner? Question ${n} stays available too.`)) return;
      await call("t_review_act", { p_class: R.cls, p_action: "put_back" }, "Put back."); await load(); R.view = "spin"; draw();
    };
    if ($("pnext")) $("pnext").onclick = async () => { await call("t_review_act", { p_class: R.cls, p_action: "close" }); R.orig = false; await load(); R.view = "spin"; draw(); };
    $("pkey").onclick = async () => { await call("t_review_reveal", { p_class: R.cls, p_on: !d.revealed }); await load(); drawPresent(); };
    $("porig").onclick = () => { R.orig = !R.orig; drawPresent(); };
    if ($("pcalc")) $("pcalc").onclick = calc.open;
    document.querySelectorAll("[data-wb]").forEach(b => b.onclick = () => { R.wb = b.dataset.wb; EOC.store.set("eoc_rv_wb", R.wb); drawPresent(); });
    if ($("wbadd")) $("wbadd").onclick = () => wbSize(400);
    if ($("wbless")) $("wbless").onclick = () => wbSize(-400);
    $("pzo").onclick = () => zoom(-0.15); $("pzi").onclick = () => zoom(0.15); $("pfull").onclick = full;
    document.getElementById("rvtools").style.display = ""; R.inkOn = true;
    snapAxes(); setupInk(); setTool(R.tool);
    drawStat(); drawConf();
    stopPoll();
    R.poll = setInterval(async () => { if (S.tab !== "review" || R.view !== "present") return stopPoll(); try { await load(); drawStat(); drawConf(); } catch (e) {} }, 3000);
  }
  // Submitted count always; the spread of answers only after the reveal.
  function drawStat() {
    const box = document.getElementById("pstat"); if (!box) return;
    const d = R.d, n = d.cur_item, key = d.keys[n], N = d.students.length;
    let h = `<div class="statbar"><span class="subcount">✋ <b>${d.submitted}</b> of ${N} submitted</span>`;
    if (d.revealed && key) {
      const ans = d.answers || [], tot = ans.reduce((t, a) => t + a.n, 0), right = ans.filter(a => a.correct).reduce((t, a) => t + a.n, 0);
      h += `<span class="keytxt"><b>Answer: ${key.key}</b> <span class="mutedtxt">· ${esc(key.std || "")} · DOK ${key.dok || ""}</span></span>
        <span class="subcount">${tot ? Math.round(100 * right / tot) : 0}% correct</span></div>
        ${ans.length ? `<div class="dist">${ans.map(a => `<div class="drow ${a.correct ? "ok" : ""}"><span class="dlab">${a.correct ? "✓ " : ""}${EOC.relLabel(n, a.label)}</span>
          <div class="meter" style="flex:1"><i style="width:${100 * a.n / Math.max(1, tot)}%;background:${a.correct ? "var(--good)" : "#C9776E"}"></i></div><b>${a.n}</b></div>`).join("")}</div>` : ""}`;
    } else h += `<span class="mutedtxt">Answers stay hidden until you reveal.</span></div>`;
    box.innerHTML = h;
  }
  function wbHtml() {
    if (R.wb === "off") return "";
    return `<div id="wb" class="wb ${R.wb === "blank" ? "" : "grid"}" style="height:${R.wbH}px">${R.wb === "axes" ? `<i class="wbx"></i><i class="wby"></i>` : ""}</div>`;
  }
  // put the y-axis on a grid line near the middle
  function snapAxes() { const wb = document.getElementById("wb"), y = wb && wb.querySelector(".wby"); if (y) y.style.left = (Math.round(wb.clientWidth / 2 / 30) * 30 - 2) + "px"; }
  addEventListener("resize", snapAxes);
  function wbSize(dh) {
    R.wbH = Math.max(WB_H, Math.min(4000, R.wbH + dh));
    const wb = document.getElementById("wb"); if (wb) wb.style.height = R.wbH + "px";
    if (dh > 0) wb && wb.scrollIntoView({ block: "end", behavior: "smooth" });
  }
  function zoom(dz) { R.zoom = Math.max(0.8, Math.min(2.6, +(R.zoom + dz).toFixed(2))); EOC.store.set("eoc_rv_zoom", R.zoom); drawPresent(); }
  function drawConf() {
    const box = document.getElementById("pconf"); if (!box) return;
    const d = R.d; if (d.phase !== "done" && !d.revealed) { box.innerHTML = ""; return; }
    const c = d.conf[d.cur_item] || [0, 0, 0, 0], tot = c.reduce((a, b) => a + b, 0), N = d.students.length;
    box.innerHTML = `<div class="confbar"><b>Student confidence · ${tot} of ${N} rated</b>
      <div class="cbars">${CONF.map(([e, l, col], i) => `<div class="cb"><span>${e} ${l}</span><div class="meter" style="flex:1"><i style="width:${tot ? 100 * c[i] / tot : 0}%;background:${col}"></i></div><b>${c[i]}</b></div>`).join("")}</div></div>`;
  }

  // ---------------- shared ink for other presenter screens ----------------
  // Each screen keeps its own strokes and whiteboard height, keyed by name.
  const inkStore = {}; let inkKey = "review";
  function useInk(key) {
    if (key === inkKey) return;
    inkStore[inkKey] = { strokes: R.strokes, undo: R.undo, wbH: R.wbH };
    const s = inkStore[key] || { strokes: [], undo: [], wbH: WB_H };
    R.strokes = s.strokes; R.undo = s.undo; R.wbH = s.wbH; inkKey = key;
  }
  window.EOCInk = {
    use: useInk,
    // put stage() inside the element with id="rvstage" class="stage"
    bar: () => `<div class="wbbar"><b>🧾 Whiteboard:</b>${WB_MODES.map(([k, l]) => `<button class="wbm ${R.wb === k ? "on" : ""}" data-wb="${k}">${l}</button>`).join("")}</div>`,
    stage: () => wbHtml() + `<canvas id="ink"></canvas>`,
    more: () => R.wb !== "off" ? `<div class="wbmore"><button class="btn alt sm" id="wbless">− Less space</button><button class="btn alt sm" id="wbadd">＋ More space</button></div>` : "",
    wire(redraw) {
      document.querySelectorAll("[data-wb]").forEach(b => b.onclick = () => { R.wb = b.dataset.wb; EOC.store.set("eoc_rv_wb", R.wb); redraw(); });
      const a = document.getElementById("wbadd"), l = document.getElementById("wbless");
      if (a) a.onclick = () => wbSize(400); if (l) l.onclick = () => wbSize(-400);
      document.getElementById("rvtools").style.display = ""; R.inkOn = true; document.body.classList.add("rvpresent");
      snapAxes(); setupInk(); setTool(R.tool);
    },
    hide() { setTool("cursor"); R.inkOn = false; document.getElementById("rvtools").style.display = "none"; },
  };

  // ---------------- INK (pen / marker / eraser / laser) ----------------
  const DPR = () => window.devicePixelRatio || 1;
  function setupInk() {
    const st = document.getElementById("rvstage"), cv = document.getElementById("ink"); if (!st) return;
    const size = () => { const r = DPR(); cv.style.width = st.offsetWidth + "px"; cv.style.height = st.offsetHeight + "px"; cv.width = st.offsetWidth * r; cv.height = st.offsetHeight * r; paint(); };
    new ResizeObserver(size).observe(st); size();
    st.querySelectorAll("img").forEach(i => i.complete || i.addEventListener("load", size));
    const at = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.width]; };
    cv.onpointerdown = e => {
      if (!["pen", "hl", "eraser"].includes(R.tool)) return;
      e.preventDefault(); cv.setPointerCapture(e.pointerId); R.down = true;
      if (R.tool === "eraser") return erase(at(e));
      R.cur = { hl: R.tool === "hl", color: R.tool === "hl" ? R.hl : R.color, w: R.tool === "hl" ? 24 : 4, pts: [at(e)] }; paint();
    };
    cv.onpointermove = e => {
      if (!R.down) return; if (R.tool === "eraser") return erase(at(e));
      if (!R.cur) return; (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach(ev => R.cur.pts.push(at(ev))); paint();
    };
    cv.onpointerup = cv.onpointercancel = () => { R.down = false; if (R.cur) { R.strokes.push(R.cur); R.undo.push({ t: "add", s: R.cur }); } R.cur = null; paint(); };
  }
  function paint() {
    const cv = document.getElementById("ink"); if (!cv) return;
    const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, r = DPR();
    ctx.clearRect(0, 0, W, H);
    [...R.strokes, ...(R.cur ? [R.cur] : [])].forEach(s => {
      ctx.save(); ctx.globalAlpha = s.hl ? 0.38 : 1; if (s.hl) ctx.globalCompositeOperation = "multiply";
      ctx.strokeStyle = s.color; ctx.lineWidth = s.w * r; ctx.lineCap = ctx.lineJoin = "round"; ctx.beginPath();
      s.pts.forEach(([x, y], i) => i ? ctx.lineTo(x * W, y * W) : ctx.moveTo(x * W, y * W));
      if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] * W + 0.5, s.pts[0][1] * W);
      ctx.stroke(); ctx.restore();
    });
  }
  function erase([x, y]) {
    const cv = document.getElementById("ink"), W = cv.width, H = cv.height;
    const hit = R.strokes.filter(s => s.pts.some(([px, py]) => Math.hypot((px - x) * W, (py - y) * W) < (s.w / 2 + 12) * DPR()));
    hit.forEach(s => { R.strokes.splice(R.strokes.indexOf(s), 1); R.undo.push({ t: "del", s }); }); if (hit.length) paint();
  }
  function undo() {
    const u = R.undo.pop(); if (!u) return toast("Nothing to undo");
    if (u.t === "add") R.strokes.splice(R.strokes.indexOf(u.s), 1); else if (u.t === "del") R.strokes.push(u.s); else R.strokes = u.saved;
    paint();
  }
  function clearInk() { if (!R.strokes.length) return; R.undo.push({ t: "clear", saved: R.strokes }); R.strokes = []; paint(); }

  // laser
  const lz = document.getElementById("laser"), lctx = lz.getContext("2d"); let trail = [], run = false;
  const sizeLz = () => { lz.width = innerWidth * DPR(); lz.height = innerHeight * DPR(); }; addEventListener("resize", sizeLz); sizeLz();
  const addPt = e => { trail.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (!run) { run = true; requestAnimationFrame(lzFrame); } };
  lz.addEventListener("pointermove", addPt); lz.addEventListener("pointerdown", addPt);
  lz.addEventListener("wheel", e => window.scrollBy(0, e.deltaY), { passive: true });
  function lzFrame() {
    const now = performance.now(), r = DPR(); trail = trail.filter(p => now - p.t < 650);
    lctx.setTransform(r, 0, 0, r, 0, 0); lctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = 1; i < trail.length; i++) { const a = 1 - (now - trail[i].t) / 650;
      lctx.strokeStyle = `rgba(255,40,40,${a * 0.55})`; lctx.lineWidth = 7 * a + 1; lctx.lineCap = "round";
      lctx.beginPath(); lctx.moveTo(trail[i - 1].x, trail[i - 1].y); lctx.lineTo(trail[i].x, trail[i].y); lctx.stroke(); }
    const l = trail[trail.length - 1];
    if (l) { lctx.shadowColor = "rgba(255,0,0,.9)"; lctx.shadowBlur = 18; lctx.fillStyle = "#FF2A2A"; lctx.beginPath(); lctx.arc(l.x, l.y, 9, 0, 7); lctx.fill(); lctx.shadowBlur = 0; }
    trail.length ? requestAnimationFrame(lzFrame) : (run = false, lctx.clearRect(0, 0, innerWidth, innerHeight));
  }

  // toolbar
  function setTool(t) {
    R.tool = t;
    document.querySelectorAll("#rvtools [data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t));
    document.body.classList.toggle("drawing", ["pen", "hl", "eraser"].includes(t));
    document.body.classList.toggle("lasering", t === "laser");
    const sw = document.getElementById("rvsw"), cols = t === "hl" ? HLS : t === "pen" ? PENS : [];
    sw.innerHTML = cols.map(c => `<button class="sw ${(t === "hl" ? R.hl : R.color) === c ? "on" : ""}" data-c="${c}"><i style="background:${c}"></i></button>`).join("");
    sw.style.display = cols.length ? "" : "none";
    sw.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { t === "hl" ? R.hl = b.dataset.c : R.color = b.dataset.c; setTool(t); });
  }
  document.querySelectorAll("#rvtools [data-tool]").forEach(b => b.onclick = () => setTool(R.tool === b.dataset.tool && b.dataset.tool !== "cursor" ? "cursor" : b.dataset.tool));
  document.getElementById("rvundo").onclick = undo;
  document.getElementById("rvclear").onclick = clearInk;
  document.addEventListener("keydown", e => {
    if (!R.inkOn || e.target.closest("input,select,textarea")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); return undo(); }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = { v: "cursor", escape: "cursor", p: "pen", h: "hl", e: "eraser", l: "laser" }[e.key.toLowerCase()];
    if (k) { e.preventDefault(); setTool(k); }
  });
})();
