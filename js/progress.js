// Homework progress: the 14-night strip, status banner, and stat tiles.
// Used by the student Homework tab (index.html) and the teacher's Homework → Progress page (teacher.html),
// so both always agree on what "done", "missing", and "on track" mean.
//
// A night is DONE at 70+ points, counted BEFORE late deductions: work made up late still turns green here
// (the gradebook still applies the late penalty). Missing = past due and under 70; it can be made up until it closes.
(function () {
  const DONE_AT = 70;
  const EOC_DATE = "2027-01-14";          // tentative Math 1 EOC date
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const md = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };

  // n = { status: upcoming|open|late|closed, raw, started }
  function kind(n) {
    if (n.raw >= DONE_AT) return "done";
    if (n.status === "upcoming") return "up";
    if (n.status === "open") return n.started ? "wip" : "open";
    return n.status === "closed" ? "closed" : "miss";
  }
  const LABEL = { done: "Done", wip: "Started", open: "Open now", miss: "Missing", closed: "Closed (missed)", up: "Not open yet" };

  // Totals for the banner and tiles. nights = [{ id, title, status, raw, score, started, due, opens }]
  function summarize(nights) {
    const now = new Date(), ks = nights.map(kind);
    const dueSoFar = nights.filter(n => n.due && new Date(n.due) < now);
    const missing = nights.filter((n, i) => ks[i] === "miss" || ks[i] === "closed");
    return {
      total: nights.length, done: ks.filter(k => k === "done").length,
      missing, makeup: nights.filter((n, i) => ks[i] === "miss"),
      open: nights.filter((n, i) => ks[i] === "open" || ks[i] === "wip"),
      dueSoFar: dueSoFar.length,
      avg: dueSoFar.length ? Math.round(10 * dueSoFar.reduce((t, n) => t + (+n.score || 0), 0) / dueSoFar.length) / 10 : null,
      days: Math.max(0, Math.round((new Date(EOC_DATE + "T00:00:00") - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5)),   // calendar days
    };
  }

  // Row of night tiles. A gap marks winter break (more than 5 days between nights opening).
  function strip(nights, { small = false, attr = n => "" } = {}) {
    let html = "", prev = null;
    nights.forEach((n, i) => {
      if (prev && n.opens && prev.opens && (new Date(n.opens) - new Date(prev.opens)) > 5 * 864e5)
        html += `<span class="pgap" title="Winter break">${small ? "❄" : "❄ break"}</span>`;
      const k = kind(n), num = (n.title.match(/\d+/) || [i + 1])[0];
      html += `<button class="ptile k-${k}" ${k === "up" ? "disabled" : ""} ${attr(n)}
        title="${esc(n.title)}: ${LABEL[k]}${n.started || k === "done" ? ` · ${Math.round(+n.score || 0)} pts` : ""}${n.due ? ` · due ${md(n.due)}` : ""}">
        <b>${num}</b>${small ? "" : `<small>${n.due ? md(n.due) : ""}</small>`}</button>`;
      prev = n;
    });
    if (!small) html += `<span class="peoc" title="Math 1 EOC (tentative)">🎯 EOC<small>${md(EOC_DATE + "T12:00:00")}</small></span>`;
    return `<div class="pstrip ${small ? "sm" : ""}">${html}</div>`;
  }

  const legend = () => `<div class="plegend">${["done", "wip", "open", "miss", "up"].map(k => `<span><i class="k-${k}"></i>${LABEL[k]}</span>`).join("")}</div>`;

  // One-line status for a student
  function status(sum) {
    const n = sum.missing.length;
    if (!n) return { cls: "ok", icon: "🟢", text: sum.done ? "On track! Every night that's due is done." : "On track. Your first night is coming up." };
    return n === 1 ? { cls: "warn", icon: "🟡", text: "1 night behind" } : { cls: "bad", icon: "🔴", text: `${n} nights behind` };
  }

  window.EOCProg = { DONE_AT, EOC_DATE, kind, LABEL, summarize, strip, legend, status };
})();
