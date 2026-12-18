// ---------------- FAMILY UPDATES (Homework → Family updates) ----------------
// Parent emails (pasted in by the teacher), a personalized progress email for each student, and a button that
// opens it as a draft in the teacher's own Outlook (desktop app via mailto, or Outlook on the web).
// Nothing is sent from the site: the teacher reviews each draft and clicks Send in Outlook.
// Uses nightsFor(), students(), stateMap(), D(), call(), toast() from teacher.html and EOCProg from js/progress.js.
(function () {
  const EMAIL_RE = /[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  const SITE = location.origin + location.pathname.replace(/[^/]*$/, "");
  const opened = new Set();               // students whose draft was opened this visit
  let fam = null;                         // { [student id]: { emails: [], last: {at, kind} } }
  const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const day = iso => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" }).replace(",", "");
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s'-]/g, " ").replace(/['-]/g, "");
  const words = s => norm(s).split(/\s+/).filter(Boolean);

  // ---- progress for one student (same rules as the Progress page and the student dashboard) ----
  function progressFor(stu, sm) {
    const nights = nightsFor(stu, sm), sum = EOCProg.summarize(nights);
    const by = {};
    for (const a of D().assignments) for (const p of a.parts) {
      const st = sm[stu.id + "|" + p.id]; if (!st || !st.done) continue;
      const t = by[p.topic] || (by[p.topic] = { topic: p.topic, tried: 0, first: 0 });
      t.tried++; if (st.correct && !st.wrong && !st.hint) t.first++;
    }
    const weak = Object.values(by).filter(t => t.tried >= 3).map(t => ({ ...t, pct: Math.round(100 * t.first / t.tried) }))
      .filter(t => t.pct < 80).sort((a, b) => a.pct - b.pct).slice(0, 2);
    return { nights, sum, weak, behind: sum.missing.length };
  }

  // ---- the email: built from a template the teacher can edit (saved in this browser only) ----
  // Blanks in {braces} fill in for each student. {status} becomes the on-track or behind paragraph; {topics} the topics line.
  const TPL_DEFAULT = {
    subject: "Math 1 EOC Review: {first}'s homework update",
    body: "Hello,\n\nThis is a quick update on {first}'s EOC Review homework in Honors Math 1. Each night is a short set of EOC-style questions on our review site, and each one counts as a Prepare grade.\n\n{status}\n\n{topics}\n\nThe Math 1 EOC is tentatively scheduled for Thursday, January 14 ({EOC days} days away). The review site is here: {site}\n\nThank you for your support. Please reach out with any questions.\n\n{teacher}",
    ontrack: "Good news: {first} is on track, with every night due so far completed ({done} of {due}) and an average of {average}. Please keep encouraging that steady effort.",
    behind: "So far, {first} has completed {done} of the {due} nights that are due (current average: {average}). Still missing:\n{missing nights}\n\n{make-up}",
    makeup: "Missing nights can still be completed for credit until {make-up date} (a small late deduction applies). The \"Still to do\" list at the top of {first}'s Homework tab links straight to each one.",
    topics: "Topics worth reviewing: {weak topics}. The review site has a short lesson for each topic.",
  };
  const TPL_FIELDS = [
    ["subject", "Subject", 1, "Every email"],
    ["body", "Email", 12, "Every email. {status} and {topics} become the parts below."],
    ["ontrack", "{status} when the student is on track", 3, ""],
    ["behind", "{status} when the student is behind", 4, "{missing nights} lists each missing night. {make-up} becomes the next part, or nothing if no night can still be made up."],
    ["makeup", "{make-up}", 3, ""],
    ["topics", "{topics}", 2, "Left out when the student has no weak topics (under 80% right on the first try, 3 or more tried)."],
  ];
  const BLANKS = ["first", "last", "done", "due", "average", "missing nights", "make-up date", "weak topics", "EOC days", "site", "teacher"];
  const TPL_KEY = () => "eoc_family_tpl_v1:" + ((D().me || {}).id || "");
  function getTpl() {
    try { const t = JSON.parse(localStorage.getItem(TPL_KEY()) || "null"); if (t && typeof t === "object") return Object.assign({}, TPL_DEFAULT, t); } catch (e) {}
    return Object.assign({}, TPL_DEFAULT);
  }
  const tplEdited = () => { try { return !!localStorage.getItem(TPL_KEY()); } catch (e) { return false; } };
  function blanksFor(stu, pr) {
    const s = pr.sum;
    return {
      "first": stu.first, "last": stu.last, "done": String(s.done), "due": String(s.dueSoFar),
      "average": s.avg != null ? String(s.avg) : "not available yet",
      "missing nights": s.missing.map(n => `- ${n.title} (was due ${day(n.due)}): ${n.status === "closed" ? "closed, can no longer be made up" : n.started ? `${Math.round(n.raw)} of 70 points so far` : "not started"}`).join("\n"),
      "make-up date": s.makeup.length ? day(s.makeup[0].closes) : "",
      "weak topics": pr.weak.map(t => EOC.topicName(t.topic)).join(" and "),
      "EOC days": String(s.days), "site": SITE, "teacher": D().me.name || "Your Math 1 teacher",
    };
  }
  const fill = (text, v) => String(text || "").replace(/\{([^{}]+)\}/g, (m, k) => k in v ? v[k] : m);
  const tidy = t => t.split("\n").map(l => l.replace(/\s+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  function email(stu, pr, tpl) {
    tpl = tpl || getTpl();
    const v = blanksFor(stu, pr);
    v["make-up"] = pr.behind && pr.sum.makeup.length ? fill(tpl.makeup, v) : "";
    v["status"] = fill(pr.behind ? tpl.behind : tpl.ontrack, v);
    v["topics"] = pr.weak.length ? fill(tpl.topics, v) : "";
    return { subject: tidy(fill(tpl.subject, v)).replace(/\n+/g, " "), body: tidy(fill(tpl.body, v)), kind: pr.behind ? "behind" : "on_track" };
  }

  // ---- template editor ----
  function editTemplate(rows) {
    const t = getTpl(), known = new Set([...BLANKS, "status", "topics", "make-up"]);
    const sample = rows.slice().sort((a, b) => b.pr.behind - a.pr.behind);
    const ov = document.createElement("div"); ov.className = "overlay";
    ov.innerHTML = `<div class="modal" style="max-width:1100px;width:96vw">
      <h2><span>✏️ Edit the family update email</span><button class="x" id="tx">×</button></h2>
      <p class="mutedtxt" style="margin:-4px 0 10px">Change any wording. Blanks in <b>{braces}</b> fill in for each student; click a blank to add it where your cursor is.
        Your template is saved <b>on this computer only</b> (in this browser).</p>
      <div class="row" style="gap:6px;margin-bottom:10px">${BLANKS.concat(["status", "topics", "make-up"]).map(b => `<button class="tmchip" data-blank="${esc(b)}">{${esc(b)}}</button>`).join("")}</div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px">
        <div>${TPL_FIELDS.map(([k, label, rows_, help]) => `<label style="display:block;margin-bottom:10px"><b style="font-size:.9rem">${esc(label)}</b>${help ? `<span class="mutedtxt" style="font-size:.8rem;display:block">${esc(help)}</span>` : ""}
            ${rows_ === 1 ? `<input data-tk="${k}" value="${esc(t[k])}" style="width:100%">` : `<textarea data-tk="${k}" rows="${rows_}" style="width:100%;font:inherit;font-size:.92rem">${esc(t[k])}</textarea>`}</label>`).join("")}
          <div id="twarn" class="bad" style="font-size:.88rem"></div></div>
        <div><div class="row" style="justify-content:space-between;margin-bottom:6px"><b>Preview</b>
            ${sample.length ? `<select id="tstu">${sample.map(r => `<option value="${r.s.id}">${esc(r.s.first)} ${esc(r.s.last)} · ${r.pr.behind ? r.pr.behind + " behind" : "on track"}</option>`).join("")}</select>` : ""}</div>
          <p class="mutedtxt" style="margin:0 0 6px" id="tsubj"></p><pre class="fmail" id="tprev" style="max-height:58vh;overflow:auto"></pre></div>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn" id="tsave">Save template</button><button class="btn alt" id="tcancel">Cancel</button>
        <button class="btn alt" id="treset" style="margin-left:auto" title="Go back to the original wording">↺ Reset to the original</button></div></div>`;
    document.body.appendChild(ov);
    const $ = q => ov.querySelector(q), fields = [...ov.querySelectorAll("[data-tk]")];
    let last = fields[1];
    const cur = () => Object.fromEntries(fields.map(f => [f.dataset.tk, f.value]));
    const draw = () => {
      const tp = cur(), unknown = new Set();
      for (const f of fields) for (const m of f.value.matchAll(/\{([^{}]+)\}/g)) if (!known.has(m[1])) unknown.add(m[1]);
      $("#twarn").textContent = unknown.size ? `Not a blank this page knows, so it will show as typed: ${[...unknown].map(u => "{" + u + "}").join(", ")}` : "";
      const r = sample.find(x => x.s.id === +($("#tstu") || {}).value) || sample[0];
      if (!r) { $("#tprev").textContent = "Add students to see a preview."; return; }
      const m = email(r.s, r.pr, tp);
      $("#tsubj").innerHTML = `<b>Subject:</b> ${esc(m.subject)}`; $("#tprev").textContent = m.body;
    };
    fields.forEach(f => { f.oninput = draw; f.onfocus = () => { last = f; }; });
    ov.querySelectorAll("[data-blank]").forEach(b => b.onclick = () => {
      const f = last, ins = "{" + b.dataset.blank + "}", a = f.selectionStart ?? f.value.length, z = f.selectionEnd ?? a;
      f.value = f.value.slice(0, a) + ins + f.value.slice(z); f.focus(); f.selectionStart = f.selectionEnd = a + ins.length; draw();
    });
    if ($("#tstu")) $("#tstu").onchange = draw;
    const close = () => ov.remove();
    $("#tx").onclick = close; $("#tcancel").onclick = close;
    $("#treset").onclick = () => { if (!confirm("Go back to the original email wording? Your changes will be lost.")) return;
      fields.forEach(f => { f.value = TPL_DEFAULT[f.dataset.tk]; }); draw(); };
    $("#tsave").onclick = () => {
      const tp = cur(), same = Object.keys(TPL_DEFAULT).every(k => tp[k] === TPL_DEFAULT[k]);
      try { if (same) localStorage.removeItem(TPL_KEY()); else localStorage.setItem(TPL_KEY(), JSON.stringify(tp)); }
      catch (e) { toast("This browser won't save the template (private window?)."); return; }
      close(); toast(same ? "Using the original email wording." : "Template saved on this computer.", true); window.renderFamily();
    };
    draw();
  }

  function draftUrl(to, subject, body, mode) {
    const e = encodeURIComponent, b = body.replace(/\n/g, "\r\n");
    if (mode === "web") return `https://outlook.office.com/mail/deeplink/compose?to=${e(to.join(","))}&subject=${e(subject)}&body=${e(b)}`;
    return `mailto:${to.map(e).join(";")}?subject=${e(subject)}&body=${e(b)}`;
  }
  async function openDraft(to, m, mode) {
    let url = draftUrl(to, m.subject, m.body, mode);
    if (mode !== "web" && url.length > 1900) {    // Windows limits mailto length: open without the body and copy the body instead
      try { await navigator.clipboard.writeText(m.body); } catch (e) {}
      url = draftUrl(to, m.subject, "", mode);
      toast("This one is long, so the message is copied: click in the Outlook draft and paste (Ctrl+V).", true);
    }
    if (mode === "web") window.open(url, "_blank", "noopener"); else location.href = url;
  }

  // ---- import: paste anything, pull out emails, match each line to a student by name ----
  function parse(text, roster) {
    const rows = [], unmatched = [];
    const idx = roster.map(s => ({ s, f: words(s.first), l: words(s.last) }));
    const lastCount = {}; idx.forEach(x => x.l.forEach(w => lastCount[w] = (lastCount[w] || 0) + 1));
    for (const raw of text.split(/\r?\n/)) {
      const ems = [...new Set((raw.match(EMAIL_RE) || []).map(e => e.toLowerCase()))]; if (!ems.length) continue;
      const w = new Set(words(raw.replace(EMAIL_RE, " ")));
      let hit = idx.filter(x => x.l.every(t => w.has(t)) && x.f.some(t => w.has(t)));            // last name + first name
      if (hit.length !== 1) { const h2 = idx.filter(x => x.l.every(t => w.has(t)) && x.l.every(t => lastCount[t] === 1)); if (h2.length === 1) hit = h2; }   // unique last name
      if (hit.length === 1) rows.push({ s: hit[0].s, emails: ems, line: raw.trim() });
      else unmatched.push({ emails: ems, line: raw.trim(), options: hit.map(h => h.s) });
    }
    const merged = {}; for (const r of rows) (merged[r.s.id] = merged[r.s.id] || { s: r.s, emails: new Set() }), r.emails.forEach(e => merged[r.s.id].emails.add(e));
    return { matched: Object.values(merged).map(m => ({ s: m.s, emails: [...m.emails] })), unmatched };
  }

  function importBox(roster) {
    const ov = document.createElement("div"); ov.className = "overlay";
    ov.innerHTML = `<div class="modal" style="max-width:820px">
      <h2><span>📋 Paste parent emails</span><button class="x" id="fx">×</button></h2>
      <p class="sub" style="margin-top:-4px">Upload a CSV, or paste straight from a spreadsheet, a PowerSchool or Canvas export, or a list in an email. Each row should have a student's name and one or more emails, in any order and with any extra columns. Rows without an email are skipped.</p>
      <div class="row" style="margin-bottom:8px"><label class="btn alt" style="cursor:pointer">📄 Upload a CSV<input type="file" id="fcsv" accept=".csv,.txt,text/csv" hidden></label>
        <span class="mutedtxt" id="fcsvname">or paste below</span></div>
      <textarea id="fpaste" rows="9" style="width:100%;font-family:monospace;font-size:.85rem" placeholder="Ortiz, Ben    ben.parent@gmail.com; other.guardian@yahoo.com&#10;Maya Ruiz - mruiz.family@outlook.com"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn" id="fgo">Find matches</button><span class="mutedtxt">Nothing is saved until you click Save.</span></div>
      <div id="fres"></div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.querySelector("#fx").onclick = close; ov.onclick = e => { if (e.target === ov) close(); };
    ov.querySelector("#fcsv").onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      const text = (await f.text()).replace(/^\uFEFF/, "");
      // one student per row: commas between columns become tabs; commas inside quotes ("Last, First") stay
      const rows = []; let row = "", q = false;
      for (const ch of text) { if (ch === '"') q = !q; else if (ch === "," && !q) row += "\t"; else if ((ch === "\n" || ch === "\r") && !q) { if (row.trim()) rows.push(row); row = ""; } else row += ch; }
      if (row.trim()) rows.push(row);
      ov.querySelector("#fpaste").value = rows.join("\n");
      ov.querySelector("#fcsvname").textContent = `${f.name}: ${rows.length} row${rows.length === 1 ? "" : "s"}`;
      ov.querySelector("#fgo").click();
    };
    ov.querySelector("#fgo").onclick = () => {
      const r = parse(ov.querySelector("#fpaste").value, roster), box = ov.querySelector("#fres");
      const missing = roster.filter(s => !r.matched.some(m => m.s.id === s.id) && !(fam[s.id] || {}).emails?.length);
      box.innerHTML = `
        <h3 style="margin:14px 0 6px">✅ Matched ${r.matched.length} student${r.matched.length === 1 ? "" : "s"}</h3>
        ${r.matched.length ? `<table class="t"><tr><th>Student</th><th>Emails found</th></tr>${r.matched.map(m => `<tr><td><b>${esc(m.s.last)}</b>, ${esc(m.s.first)}</td>
          <td><input data-ms="${m.s.id}" value="${esc(m.emails.join(", "))}" style="width:100%"></td></tr>`).join("")}</table>` : ""}
        ${r.unmatched.length ? `<h3 style="margin:14px 0 6px">⚠️ ${r.unmatched.length} line${r.unmatched.length === 1 ? "" : "s"} I couldn't match: pick the student</h3>
          <table class="t"><tr><th>Line</th><th>Student</th></tr>${r.unmatched.map((u, i) => `<tr><td class="mutedtxt" style="font-size:.85rem;max-width:420px;overflow-wrap:anywhere">${esc(u.line)}</td>
          <td><select data-un="${i}"><option value="">— skip —</option>${(u.options.length ? u.options : roster).map(s => `<option value="${s.id}">${esc(s.last)}, ${esc(s.first)}</option>`).join("")}</select></td></tr>`).join("")}</table>` : ""}
        ${missing.length ? `<p class="mutedtxt" style="margin-top:10px">Still no email for: ${missing.map(s => esc(s.first + " " + s.last)).join(", ")}.</p>` : ""}
        <div class="row" style="margin-top:12px"><button class="btn" id="fsave">Save</button>
          <label class="mutedtxt"><input type="checkbox" id="frep"> Replace existing emails for these students (otherwise they're added)</label></div>`;
      const sv = box.querySelector("#fsave");
      if (sv) sv.onclick = async () => {
        const rep = box.querySelector("#frep").checked, add = {};
        box.querySelectorAll("[data-ms]").forEach(i => add[i.dataset.ms] = (i.value.match(EMAIL_RE) || []));
        box.querySelectorAll("[data-un]").forEach(sel => { if (sel.value) add[sel.value] = (add[sel.value] || []).concat(r.unmatched[+sel.dataset.un].emails); });
        const rows = Object.entries(add).map(([s, em]) => ({ s: +s, emails: [...new Set((rep ? [] : (fam[s] || {}).emails || []).concat(em.map(e => e.toLowerCase())))] }));
        if (!rows.length) return toast("Nothing to save.");
        await call("t_family_save", { p_rows: rows }, `Saved emails for ${rows.length} student${rows.length === 1 ? "" : "s"}.`);
        close(); fam = null; window.renderFamily();
      };
    };
  }

  function preview(stu, pr, mode) {
    const m = email(stu, pr), to = (fam[stu.id] || {}).emails || [];
    const ov = document.createElement("div"); ov.className = "overlay";
    ov.innerHTML = `<div class="modal" style="max-width:720px">
      <h2><span>✉️ ${esc(stu.first)} ${esc(stu.last)}</span><button class="x" id="px">×</button></h2>
      <p class="mutedtxt" style="margin:-4px 0 8px"><b>To:</b> ${to.length ? esc(to.join(", ")) : "<span class='bad'>no email yet</span>"}<br><b>Subject:</b> ${esc(m.subject)}</p>
      <pre class="fmail">${esc(m.body)}</pre>
      <div class="row" style="margin-top:10px">
        ${to.length ? `<button class="btn" id="popen">Open in Outlook</button>` : ""}
        <button class="btn alt" id="pme" title="Opens the same email addressed to you, to see how it looks">Send a test to myself</button>
        <button class="btn alt" id="pcopy">Copy text</button></div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.querySelector("#px").onclick = close; ov.onclick = e => { if (e.target === ov) close(); };
    const po = ov.querySelector("#popen"); if (po) po.onclick = () => { close(); send(stu, pr, mode); };
    ov.querySelector("#pme").onclick = () => openDraft([D().me.email], m, mode);
    ov.querySelector("#pcopy").onclick = async () => { try { await navigator.clipboard.writeText(m.body); toast("Copied.", true); } catch (e) { toast("Couldn't copy here."); } };
  }

  // ---- Open all: desktop = one zip of Outlook draft files (.eml); web = one tab per draft ----
  const enc = new TextEncoder();
  const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {                    // plain "stored" zip, no compression; files = [{name, data: Uint8Array}]
    const parts = [], dir = []; let off = 0;
    const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const f of files) {
      const nm = enc.encode(f.name), c = crc32(f.data), sz = f.data.length;
      const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0)];
      parts.push(new Uint8Array(head), nm, f.data);
      dir.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += head.length + nm.length + sz;
    }
    const dsz = dir.reduce((t, d) => t + d.length, 0);
    return new Blob([...parts, ...dir, new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(dsz), ...u32(off), 0, 0])], { type: "application/zip" });
  }
  // An unsent Outlook message: double-click (or select all + Enter) opens it as a draft ready to send
  const b64 = s => btoa(String.fromCharCode(...enc.encode(s)));
  const eml = (to, m) => enc.encode([`To: ${to.join(", ")}`, `Subject: =?UTF-8?B?${b64(m.subject)}?=`, "X-Unsent: 1", "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(m.body.replace(/\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n")].join("\r\n"));
  async function openAll(list, mode) {
    const go = list.filter(r => r.to.length); if (!go.length) return toast("None of these students have a parent email yet.");
    if (mode === "web") {
      let blocked = 0;
      for (const r of go) { const m = email(r.s, r.pr); if (!window.open(draftUrl(r.to, m.subject, m.body, "web"), "_blank")) blocked++; }
      if (blocked === go.length) return toast("Chrome blocked the pop-ups. Click the blocked-pop-up icon at the right end of the address bar, choose “Always allow”, then click Open all again.");
      if (blocked) toast(`${go.length - blocked} opened; Chrome blocked ${blocked}. Allow pop-ups for this site (icon in the address bar) and try again.`);
    } else {
      const stamp = new Date().toISOString().slice(0, 10);
      const files = go.map(r => ({ name: `${r.s.last} ${r.s.first} - EOC update.eml`.replace(/[\\/:*?"<>|]/g, ""), data: eml(r.to, email(r.s, r.pr)) }));
      const a = document.createElement("a"); a.href = URL.createObjectURL(zip(files)); a.download = `Family updates ${stamp}.zip`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      allHelp(go.length);
    }
    go.forEach(r => opened.add(r.s.id));
    try { await call("t_family_sent", { p_rows: go.map(r => ({ s: r.s.id, kind: r.pr.behind ? "behind" : "on_track" })) }); } catch (e) {}
    fam = null; setTimeout(window.renderFamily, 300);
  }
  function allHelp(n) {
    const ov = document.createElement("div"); ov.className = "overlay";
    ov.innerHTML = `<div class="modal" style="max-width:560px"><h2><span>📥 ${n} drafts downloaded</span><button class="x" id="ax">×</button></h2>
      <ol style="line-height:1.7;margin:4px 0 10px;padding-left:20px">
        <li>Open your <b>Downloads</b> folder and double-click <b>Family updates ….zip</b>.</li>
        <li>Click <b>Extract all</b> (top of the window), then <b>Extract</b>.</li>
        <li>In the folder that opens, press <b>Ctrl+A</b> to select every file, then press <b>Enter</b>.</li>
        <li>Outlook opens each email in its own window, already addressed. Read each one and click <b>Send</b>.</li></ol>
      <p class="mutedtxt" style="margin:0">If a file opens in something other than Outlook: right-click it, choose <b>Open with → Outlook</b>, and check “Always use this app.”</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="aok">Got it</button></div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove(); ov.querySelector("#ax").onclick = close; ov.querySelector("#aok").onclick = close;
  }

  async function send(stu, pr, mode) {
    const to = (fam[stu.id] || {}).emails || []; if (!to.length) return toast(`No email saved for ${stu.first} yet.`);
    const m = email(stu, pr);
    await openDraft(to, m, mode);
    opened.add(stu.id);
    try { await call("t_family_sent", { p_rows: [{ s: stu.id, kind: m.kind }] }); fam[stu.id].last = { at: new Date().toISOString(), kind: m.kind }; } catch (e) {}
    setTimeout(window.renderFamily, 400);
  }

  window.renderFamily = async function renderFamily() {
    if (!D().classes.length) { app.innerHTML = `<div class="card">Add a class on <b>⚙️ Setup → Classes & PINs</b> first.</div>`; return; }
    if (!fam) {
      app.innerHTML = `<div class="center">Loading…</div>`;
      try { fam = Object.fromEntries((await rpc("t_family", { p_token: S.tok })).map(x => [x.s, x])); }
      catch (e) { app.innerHTML = `<div class="card err">${esc(e.message)}${/t_family/.test(e.message) ? "<br>Run the Family updates SQL file in Supabase first." : ""}</div>`; return; }
    }
    const sm = stateMap(), mode = pref("eoc_fmode", "desktop"), who = pref("eoc_fwho", "all");
    const roster = students();
    const rows = roster.map(s => ({ s, pr: progressFor(s, sm), to: (fam[s.id] || {}).emails || [], last: (fam[s.id] || {}).last }));
    const shown = rows.filter(r => who === "all" || r.pr.behind).sort((a, b) => b.pr.behind - a.pr.behind || a.s.last.localeCompare(b.s.last));
    const noEmail = rows.filter(r => !r.to.length).length, next = shown.find(r => r.to.length && !opened.has(r.s.id));
    app.innerHTML = `
      <div class="row" style="justify-content:space-between"><div><h1>Family updates</h1>
        <p class="sub">A personal progress email for each family, written from the same numbers as the Progress page. Click <b>Open in Outlook</b> and the email opens as a draft from your account: read it, then click Send. Nothing is sent from this site.</p></div>
        <div class="row">${classPicker()}<button class="btn alt" id="ftpl" title="Change the wording of the email">✏️ Edit email${tplEdited() ? " <span class='tag'>edited</span>" : ""}</button><button class="btn alt" id="fimp">📋 Paste parent emails</button></div></div>
      ${noEmail ? `<div class="card" style="background:#FFF8E6;border-color:#F3D27A;padding:12px 16px">⚠️ <b>${noEmail} student${noEmail === 1 ? " has" : "s have"} no parent email yet.</b> Use <b>📋 Paste parent emails</b>, or type one in their row below.</div>` : ""}
      <div class="row" style="gap:14px;margin:6px 0 12px;align-items:center">
        <span class="rlab" style="min-width:0">Send to</span>
        <span class="chips"><button class="tmchip ${who === "all" ? "on" : ""}" data-who="all">Every family <span>${rows.length}</span></button>
          <button class="tmchip ${who === "behind" ? "on" : ""}" data-who="behind">Only students who are behind <span>${rows.filter(r => r.pr.behind).length}</span></button></span>
        <span class="rlab" style="min-width:0;margin-left:10px">Outlook</span>
        <span class="chips"><button class="tmchip ${mode === "desktop" ? "on" : ""}" data-mode="desktop">Desktop app</button><button class="tmchip ${mode === "web" ? "on" : ""}" data-mode="web">On the web</button></span>
        <span style="margin-left:auto" class="row">
          ${shown.some(r => r.to.length) ? `<button class="btn" id="fall" title="${mode === "web" ? "Opens every draft in its own tab" : "Downloads every draft at once; open them all in Outlook"}">📬 Open all ${shown.filter(r => r.to.length).length}</button>` : ""}
          ${next ? `<button class="btn alt" id="fnext">✉️ Open next: ${esc(next.s.first)} ${esc(next.s.last)}</button>` : shown.length ? `<span class="good">✓ All opened this visit</span>` : ""}</span>
      </div>
      <div class="card scroll" style="padding:0"><table class="t">
        <tr><th>Student</th>${S.cls === "all" ? "<th>Class</th>" : ""}<th>Progress</th><th>Parent email(s)</th><th>Last update</th><th></th></tr>
        ${shown.map(r => `<tr class="${opened.has(r.s.id) ? "fopened" : ""}"><td><b>${esc(r.s.last)}</b>, ${esc(r.s.first)}</td>${S.cls === "all" ? `<td class="mutedtxt">${esc(className(r.s.class_id))}</td>` : ""}
          <td>${r.pr.behind ? `<span class="pgchip ${r.pr.behind > 1 ? "bad" : "warn"}">${r.pr.behind} behind</span>` : `<span class="pgchip ok">on track</span>`} <span class="mutedtxt">${r.pr.sum.done}/${r.pr.sum.dueSoFar} done</span></td>
          <td><input class="femail" data-fe="${r.s.id}" value="${esc(r.to.join(", "))}" placeholder="add an email" style="width:100%;min-width:220px"></td>
          <td class="mutedtxt" style="font-size:.85rem">${r.last ? `${day(r.last.at)}${opened.has(r.s.id) ? " ✓" : ""}` : "never"}</td>
          <td style="white-space:nowrap"><button class="btn alt" data-pv="${r.s.id}">👁 Preview</button> <button class="btn" data-op="${r.s.id}" ${r.to.length ? "" : "disabled"}>Open in Outlook</button></td></tr>`).join("")
          || `<tr><td colspan="6" class="mutedtxt" style="padding:16px">${who === "behind" ? "Nobody is behind right now. 🎉" : "No students in this class."}</td></tr>`}
      </table></div>
      <p class="mutedtxt" style="font-size:.85rem">"Last update" is when you last opened that family's draft from here. Emails are saved for you only; type in a row and click away to save. Tip: send a test to yourself first from any Preview.</p>`;
    wireClassPicker(window.renderFamily);
    document.getElementById("fimp").onclick = () => importBox(roster);
    document.getElementById("ftpl").onclick = () => editTemplate(rows);
    app.querySelectorAll("[data-who]").forEach(b => b.onclick = () => { setPref("eoc_fwho", b.dataset.who); window.renderFamily(); });
    app.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { setPref("eoc_fmode", b.dataset.mode); window.renderFamily(); });
    const find = id => rows.find(r => r.s.id === +id);
    app.querySelectorAll("[data-pv]").forEach(b => b.onclick = () => { const r = find(b.dataset.pv); preview(r.s, r.pr, mode); });
    app.querySelectorAll("[data-op]").forEach(b => b.onclick = () => { const r = find(b.dataset.op); send(r.s, r.pr, mode); });
    const nb = document.getElementById("fnext"); if (nb) nb.onclick = () => send(next.s, next.pr, mode);
    const ab = document.getElementById("fall"); if (ab) ab.onclick = () => openAll(shown, mode);
    app.querySelectorAll(".femail").forEach(i => i.onchange = async () => {
      const em = (i.value.match(EMAIL_RE) || []).map(e => e.toLowerCase());
      await call("t_family_save", { p_rows: [{ s: +i.dataset.fe, emails: em }] }, em.length ? "Email saved." : "Email removed.");
      fam[i.dataset.fe] = Object.assign(fam[i.dataset.fe] || {}, { emails: em }); window.renderFamily();
    });
  };
  window.leaveFamilyTab = () => { fam = null; };
  window.EOCFamily = { parse, email, progressFor, zip, eml, getTpl, TPL_DEFAULT };     // for testing
})();
