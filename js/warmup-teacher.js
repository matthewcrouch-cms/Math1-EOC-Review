// Teacher Warm-Ups: pick the class's hardest homework questions, reteach, launch twins, reveal, see who improved.
(function () {
  const W = window.WU = { cls: null, cand: null, pick: new Set(), d: null, hist: null, view: null, zoom: 1, keyOn: {}, poll: null };
  const STATUS = {
    improved: ["⬆️ Improved", "#1E8E3E", "#E7F5EB", "Missed it on the homework, got the warm-up"],
    held: ["✅ Held", "#1F6FA8", "#EAF4FB", "Got both"],
    slipped: ["⬇️ Slipped", "#B26A00", "#FFF4E0", "Got the homework, missed the warm-up"],
    stuck: ["🔁 Still stuck", "#C0392B", "#FBEAEA", "Missed both"],
    nohw: ["— No homework", "#5B6B7A", "#F1F4F7", "Didn't try this homework question"],
    absent: ["— No warm-up", "#5B6B7A", "#F1F4F7", "Didn't answer the warm-up"],
  };
  const chip = k => { const s = STATUS[k] || STATUS.absent; return `<span class="wchip" style="color:${s[1]};background:${s[2]}" title="${s[3]}">${s[0]}</span>`; };
  const tname = t => (EOC.topicName ? EOC.topicName(t) : t) || "";
  const stop = () => { if (W.poll) { clearInterval(W.poll); W.poll = null; } };

  window.renderWarmups = async function () {
    stop();
    const cls = D().classes.filter(c => c.active);
    if (!cls.length) { app.innerHTML = `<div class="card">Add a class on <b>⚙️ Setup → Classes &amp; PINs</b> first.</div>`; return; }
    if (!W.cls || !cls.find(c => c.id === W.cls)) W.cls = +(S.cls !== "all" && cls.find(c => c.id === +S.cls) ? S.cls : cls[0].id);
    app.innerHTML = `<div class="card">Loading…</div>`;
    W.d = await call("t_warm", { p_class: W.cls });
    if (W.d.session) return drawLive();
    W.view = null;
    await loadCandidates();
    drawSetup();
  };
  window.leaveWarmTab = function () { stop(); if (window.EOCInk) EOCInk.hide(); document.body.classList.remove("rvpresent"); };

  async function loadCandidates(aid) {
    [W.cand, W.hist] = await Promise.all([call("t_warm_candidates", { p_class: W.cls, p_assignment: aid || null }), call("t_warm_history", { p_class: W.cls })]);
    // pre-check the two hardest that have a twin, skipping ones this class already did when possible
    const ok = W.cand.problems.filter(p => p.has_twin && p.attempted && p.pct != null);
    W.pick = new Set([...ok.filter(p => !p.used), ...ok.filter(p => p.used)].slice(0, 2).map(p => p.problem_id));
  }

  function classSel() {
    const cls = D().classes.filter(c => c.active);
    return cls.length > 1 ? `<select id="wcls">${cls.map(c => `<option value="${c.id}" ${c.id === W.cls ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>` : `<b>${esc(cls[0].name)}</b>`;
  }
  function wireClassSel() {
    const el = document.getElementById("wcls");
    if (el) el.onchange = () => { W.cls = +el.value; renderWarmups(); };
  }

  // ---------------- SETUP: choose questions ----------------
  function drawSetup() {
    if (S.tab !== "warmups") return;
    if (window.EOCInk) EOCInk.hide(); document.body.classList.remove("rvpresent");
    const c = W.cand, probs = c.problems;
    const night = (c.nights || []).find(n => n.id === c.assignment);
    app.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-end;gap:12px;margin-bottom:6px">
        <div><h1 style="margin:0">☀️ Warm-Ups</h1>
          <p class="sub" style="margin:4px 0 0">Your class's hardest questions from a homework night, ranked by how many got them right <b>on the first try</b>.
          Reteach one, then launch its warm-up twin: same skill, new numbers.</p></div>
        <div class="row" style="gap:8px;align-items:center">${classSel()}
          <select id="wnight">${(c.nights || []).map(n => `<option value="${n.id}" ${n.id === c.assignment ? "selected" : ""}>${esc(n.title)}</option>`).join("")}</select></div>
      </div>
      <div class="card" style="padding:0;overflow:hidden">
        <table class="wtable"><thead><tr><th style="width:44px"></th><th>Question</th><th>Topic</th><th style="width:30%">Right on the first try</th><th></th></tr></thead><tbody>
        ${probs.map((p, i) => {
          const can = p.has_twin, pct = p.pct;
          return `<tr class="${W.pick.has(p.problem_id) ? "on" : ""} ${can ? "" : "dim"}">
            <td class="c"><input type="checkbox" data-pick="${p.problem_id}" ${W.pick.has(p.problem_id) ? "checked" : ""} ${can ? "" : "disabled"} aria-label="Use this question"></td>
            <td><b>${esc(p.set)} #${p.n}</b>${i < 2 && pct != null ? ` <span class="wtag hard">Hardest</span>` : ""}${p.used ? ` <span class="wtag">Used before</span>` : ""}
              ${can ? "" : `<div class="mutedtxt" style="font-size:.85rem">No warm-up version yet</div>`}</td>
            <td class="mutedtxt">${esc(tname(p.topic))}</td>
            <td>${pct == null ? `<span class="mutedtxt">No one has tried it yet</span>` :
              `<div class="wbar"><i style="width:${pct}%;background:${pct < 50 ? "#E46C5B" : pct < 75 ? "#F0A732" : "#4CAF6A"}"></i></div>
               <span class="mutedtxt" style="font-size:.88rem"><b style="color:var(--ink)">${pct}%</b> · ${p.first_try} of ${p.attempted} students</span>`}</td>
            <td class="c"><button class="btn alt sm" data-orig="${p.problem_id}">👁 Show</button></td></tr>`;
        }).join("")}
        </tbody></table>
        ${probs.length ? "" : `<p class="mutedtxt" style="padding:14px">No questions for this night.</p>`}
      </div>
      <div class="row" style="justify-content:space-between;margin-top:12px;gap:10px;flex-wrap:wrap">
        <span class="mutedtxt">${W.pick.size ? `${W.pick.size} selected. The two hardest with warm-up versions (that you haven't used yet) are checked for you.` : "Check 1 to 3 questions."}</span>
        <button class="btn" id="wstart" ${W.pick.size >= 1 && W.pick.size <= 3 ? "" : "disabled"}>▶ Start warm-up (${W.pick.size})</button>
      </div>
      <div id="worig"></div>
      ${histHtml()}`;
    wireClassSel();
    document.getElementById("wnight").onchange = async e => { await loadCandidates(e.target.value); drawSetup(); };
    app.querySelectorAll("[data-pick]").forEach(cb => cb.onchange = () => {
      cb.checked ? W.pick.add(cb.dataset.pick) : W.pick.delete(cb.dataset.pick);
      if (W.pick.size > 3) { W.pick.delete(cb.dataset.pick); cb.checked = false; toast("Pick up to 3."); }
      drawSetup();
    });
    app.querySelectorAll("[data-orig]").forEach(b => b.onclick = () => { document.getElementById("worig").innerHTML = ""; showOriginal(b.dataset.orig); });
    document.getElementById("wstart").onclick = async () => {
      const ids = probs.map(p => p.problem_id).filter(id => W.pick.has(id));
      await call("t_warm_start", { p_class: W.cls, p_assignment: c.assignment, p_problems: ids }, "Warm-up started. Students can see it now.");
      W.keyOn = {}; renderWarmups();
    };
  }

  // A homework question, big, for reteaching (from the setup list)
  async function showOriginal(pid) {
    const box = document.getElementById("worig"); if (!box) return;
    if (!S.bank) S.bank = await call("t_question_bank", {});
    let pr = null;
    for (const b of S.bank) for (const p of b.problems) if (p.id === pid) pr = { ...p, set: b.set.title };
    if (!pr) return;
    const first = !box.innerHTML;
    box.innerHTML = `<div class="card wpresent" style="margin-top:14px;font-size:${W.zoom}em">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">Last night: ${esc(pr.set)} #${pr.n}</h2><button class="btn alt sm" id="wox">✕ Close</button></div>
      ${questionHtml(pr, true, "o")}</div>`;
    document.getElementById("wox").onclick = () => box.innerHTML = "";
    wireKeys(box, () => showOriginal(pid));
    if (first) box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // stem + parts; answer and explanation behind a "Show answer" button when canShow
  function questionHtml(q, canShow, tag) {
    return `<div class="stem">${q.stem}</div>${q.parts.map(p => {
      const k = tag + p.id, on = W.keyOn[k];
      const keys = on && p.kind === "mc" ? p.answer.accept : on && p.kind === "multi" ? p.answer.set : null;
      return `<div class="part">${p.label || p.prompt ? `<div class="part-h">${p.label ? `<div class="plabel">${esc(p.label)}</div>` : ""}<div class="prompt">${p.prompt}</div></div>` : ""}
        <div class="answer">${EOC.renderInput({ ...p, last_answer: null }, {}, null, true, keys)}</div>
        ${canShow ? (on ? `<div class="fb good"><b>Answer:</b> ${p.answer_display}${p.explanation ? `<div class="x">${p.explanation}</div>` : ""}
             <div style="margin-top:6px"><button class="linkbtn2" data-key="${k}">Hide answer</button></div></div>`
          : `<button class="btn alt sm" data-key="${k}">Show answer</button>`) : ""}</div>`;
    }).join("")}`;
  }
  function wireKeys(root, redraw) {
    root.querySelectorAll("[data-key]").forEach(b => b.onclick = () => { W.keyOn[b.dataset.key] = !W.keyOn[b.dataset.key]; redraw(); });
  }

  // ---------------- LIVE: present, reveal, results ----------------
  function drawLive() {
    if (S.tab !== "warmups") return;
    const ses = W.d.session, rev = ses.phase === "revealed";
    if (!W.view || !ses.problems.find((p, i) => W.view === "o" + i || W.view === "t" + i)) W.view = "o0";
    EOCInk.use(`warm${ses.id}:${W.view}`);   // each reteach / warm-up page keeps its own notes
    const idx = +W.view.slice(1), kind = W.view[0], pr = ses.problems[idx];
    app.innerHTML = `
      <div class="wlivebar">
        <div><b>☀️ Warm-up is ${rev ? "revealed" : "live"}</b> · ${classSel()} · <span id="wcount"><b>${ses.submitted}</b> of ${ses.class_size} students finished</span></div>
        <div class="row" style="gap:6px;flex-wrap:wrap">
          <button class="btn alt sm" id="wzo" title="Smaller text">A−</button><button class="btn alt sm" id="wzi" title="Larger text">A+</button>
          ${rev ? `<button class="btn alt sm" id="whide">Hide answers</button>` : `<button class="btn sm" id="wrev">👁 Reveal answers</button>`}
          <button class="btn alt sm" id="wend">End warm-up</button></div>
      </div>
      <div class="wtabs">${ses.problems.map((p, i) => `
        <button class="${W.view === "o" + i ? "on" : ""}" data-v="o${i}">📖 Reteach: ${esc(p.hw.set)} #${p.hw.n}</button>
        <button class="${W.view === "t" + i ? "on" : ""}" data-v="t${i}">☀️ Warm-Up ${i + 1}</button>`).join("")}</div>
      ${EOCInk.bar()}
      <div class="card wpresent stage" id="rvstage" style="font-size:${W.zoom}em">
        ${kind === "o" ? `<div class="wlabel">Last night's homework · ${esc(pr.hw.set)} #${pr.hw.n}</div>${questionHtml(pr.hw, true, "o")}`
          : `<div class="wlabel">Warm-Up ${idx + 1} · same skill as ${esc(pr.hw.set)} #${pr.hw.n}</div>${twinHtml(pr, rev)}`}
        ${pr.twin.calc ? "" : `<div class="nocalc-note" style="margin-top:10px">🚫 No calculator</div>`}
        ${EOCInk.stage()}
      </div>
      ${EOCInk.more()}
      ${rev ? resultsHtml(ses) : `<p class="mutedtxt" style="margin-top:10px">Students see the warm-up now. Their answers stay hidden until you reveal, and right or wrong shows only after that.</p>`}`;
    wireClassSel();
    EOCInk.wire(drawLive);
    app.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { W.view = b.dataset.v; drawLive(); });
    wireKeys(app, drawLive);
    document.getElementById("wzo").onclick = () => { W.zoom = Math.max(0.8, W.zoom - 0.15); drawLive(); };
    document.getElementById("wzi").onclick = () => { W.zoom = Math.min(2, W.zoom + 0.15); drawLive(); };
    const ph = async p => { await call("t_warm_phase", { p_class: W.cls, p_phase: p }); W.d = await call("t_warm", { p_class: W.cls }); W.d.session ? drawLive() : renderWarmups(); };
    if (document.getElementById("wrev")) document.getElementById("wrev").onclick = () => ph("revealed");
    if (document.getElementById("whide")) document.getElementById("whide").onclick = () => ph("live");
    document.getElementById("wend").onclick = () => { if (confirm("End this warm-up? Students won't see it anymore. Results stay in Past warm-ups.")) ph("closed"); };
    stop();
    W.poll = setInterval(async () => {
      if (S.tab !== "warmups") return stop();
      try { const d = await call("t_warm", { p_class: W.cls }); const s = d.session;
        if (!s || s.id !== ses.id || s.phase !== ses.phase) { W.d = d; return s ? drawLive() : renderWarmups(); }
        W.d.session.submitted = s.submitted; const el = document.getElementById("wcount"); if (el) el.innerHTML = `<b>${s.submitted}</b> of ${s.class_size} students finished`;
      } catch (e) { stop(); }
    }, 3000);
  }

  // The twin: on the projector, the answer only appears after the reveal
  function twinHtml(pr, rev) {
    const t = pr.twin;
    return `<div class="stem">${t.stem}</div>${t.parts.map(p => {
      const keys = rev ? (p.kind === "mc" ? p.answer.accept : p.kind === "multi" ? p.answer.set : null) : null;
      return `<div class="part">${p.label || p.prompt ? `<div class="part-h">${p.label ? `<div class="plabel">${esc(p.label)}</div>` : ""}<div class="prompt">${p.prompt}</div></div>` : ""}
        <div class="answer">${EOC.renderInput({ ...p, last_answer: null }, {}, null, true, keys)}</div>
        ${rev ? `<div class="fb good"><b>Answer:</b> ${p.answer_display}${p.explanation ? `<div class="x">${p.explanation}</div>` : ""}</div>` : ""}</div>`;
    }).join("")}`;
  }

  function resultsHtml(ses) {
    return `<h2 style="margin:22px 0 8px">How the class did <span class="mutedtxt" style="font-size:.85rem;font-weight:500">(only you see this)</span></h2>
      <div class="wresgrid">${ses.problems.map((pr, i) => {
        const r = pr.results || {}, parts = r.parts || [], stu = r.students || [];
        const cnt = {}; stu.forEach(s => cnt[s.status] = (cnt[s.status] || 0) + 1);
        return `<div class="card"><h3 style="margin:0 0 6px">Warm-Up ${i + 1} <span class="mutedtxt" style="font-weight:500">· ${esc(pr.hw.set)} #${pr.hw.n}</span></h3>
          ${parts.map(p => `<div style="margin:4px 0"><b>${p.answered ? Math.round(100 * p.correct / p.answered) : 0}% correct</b> <span class="mutedtxt">(${p.correct} of ${p.answered})</span>
            ${p.choices ? `<div class="wchoices">${Object.keys(p.choices).sort().map(k => `<span><b>${k.toUpperCase()}</b> ${p.choices[k]}</span>`).join("")}</div>` : ""}</div>`).join("")}
          <div class="wsum">${["improved", "held", "slipped", "stuck"].map(k => `<div>${chip(k)}<b>${cnt[k] || 0}</b></div>`).join("")}</div>
          <details style="margin-top:8px"><summary style="cursor:pointer;font-weight:700">Every student</summary>
            <table class="wstu">${stu.map(s => `<tr><td>${esc(s.name)}</td><td>${chip(s.status)}</td></tr>`).join("")}</table></details></div>`;
      }).join("")}</div>`;
  }

  function histHtml() {
    const h = W.hist || [];
    if (!h.length) return "";
    return `<h2 style="margin:26px 0 8px">Past warm-ups</h2>
      <div class="card" style="padding:0;overflow:hidden"><table class="wtable"><thead><tr><th>Date</th><th>Question</th>
        ${["improved", "held", "slipped", "stuck"].map(k => `<th class="c">${STATUS[k][0]}</th>`).join("")}</tr></thead><tbody>
      ${h.map(s => s.items.map((it, j) => `<tr>${j === 0 ? `<td rowspan="${s.items.length}">${new Date(s.created_at).toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" })}</td>` : ""}
        <td><b>${esc(it.label || "")}</b> <span class="mutedtxt">${esc(tname(it.topic))}</span></td>
        ${["improved", "held", "slipped", "stuck"].map(k => `<td class="c">${(it.counts || {})[k] || 0}</td>`).join("")}</tr>`).join("")).join("")}
      </tbody></table></div>
      <p class="mutedtxt" style="font-size:.88rem">Improved = missed it on the homework's first try, got the warm-up. Held = got both. Slipped = got the homework, missed the warm-up. Still stuck = missed both.</p>`;
  }
})();
