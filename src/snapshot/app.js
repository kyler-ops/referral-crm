// CRM snapshot viewer. Plain JS, no libraries, no network access.
(function () {
  "use strict";
  const D = window.DATA;
  const app = document.getElementById("app");

  // ---------------------------------------------------------------- helpers
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = (n, d = 0) => (n == null || !isFinite(n) ? "" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d }));
  const moneyK = (n) => {
    if (n == null || !isFinite(n)) return "";
    const a = Math.abs(n);
    if (a >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (a >= 1e4) return "$" + Math.round(n / 1e3) + "K";
    if (a >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + Math.round(n);
  };
  const num = (n, d = 0) => (n == null || !isFinite(n) ? "" : n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (n, d = 0) => (n == null || !isFinite(n) ? "" : (n * 100).toFixed(d) + "%");
  const date = (iso) => {
    if (!iso) return "";
    const p = iso.slice(0, 10).split("-");
    return Number(p[1]) + "/" + Number(p[2]) + "/" + p[0].slice(2);
  };
  const longDate = (iso) => (iso ? new Date(iso.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
  const month = (ym) => new Date(ym + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const SLOTS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
  const colorFor = (s, i) => (s.kind === "other" ? "var(--s-other)" : s.kind === "unattributed" ? "var(--s-unattr)" : SLOTS[i % SLOTS.length]);
  const STATUS = { Active: "var(--good)", "At risk": "var(--warn)", Lapsing: "var(--serious)", Churned: "var(--critical)", "Scheduled, not started": "var(--s1)", "Never started": "var(--s-other)", Converted: "var(--good)", Scheduled: "var(--s1)", Open: "var(--warn)", Lost: "var(--s-other)" };
  const badge = (s) => '<span class="dot" style="background:' + (STATUS[s] || "var(--s-other)") + '"></span>' + esc(s);
  const clients = D.clients;
  const byId = new Map(clients.map((c) => [c.id, c]));

  // tooltip
  const tip = document.createElement("div");
  tip.className = "tip";
  document.body.appendChild(tip);
  const showTip = (html, e) => {
    tip.innerHTML = html;
    tip.style.display = "block";
    const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
    const y = Math.min(e.clientY + 14, window.innerHeight - tip.offsetHeight - 8);
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  };
  const hideTip = () => (tip.style.display = "none");

  function downloadCsv(name, cols, rows) {
    const q = (v) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const csv = [cols.map((c) => q(c.label)).join(",")].concat(rows.map((r) => cols.map((c) => q(c.value(r))).join(","))).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = name + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---------------------------------------------------------------- table
  // cols: {label, value(r) -> sortable/csv value, html?(r), num?, wrap?}
  function table(el, opts) {
    const st = { q: "", sort: opts.sort || null, facets: {} };
    const facetCols = opts.cols.filter((c) => c.facet);
    el.innerHTML =
      '<div class="tbl-tools">' +
      (opts.search === false ? "" : '<input type="search" placeholder="Search…" data-q>') +
      facetCols
        .map((c, i) => {
          const vals = [...new Set(opts.rows.map((r) => String(c.value(r) ?? "")))].filter(Boolean).sort();
          return '<select data-f="' + i + '"><option value="">All ' + esc(c.label.toLowerCase()) + "</option>" + vals.map((v) => '<option value="' + esc(v) + '">' + esc(v) + "</option>").join("") + "</select>";
        })
        .join("") +
      (opts.tools || "") +
      '<span class="count num"></span><button class="btn" data-csv>Export CSV</button></div><div class="tbl-wrap"' +
      (opts.maxHeight ? ' style="max-height:' + opts.maxHeight + '"' : "") +
      '><table class="t"><thead><tr>' +
      opts.cols.map((c, i) => '<th data-s="' + i + '" class="' + (c.num ? "r" : "") + '"' + (c.title ? ' title="' + esc(c.title) + '"' : "") + ">" + esc(c.label) + '<span class="arr"></span></th>').join("") +
      "</tr></thead><tbody></tbody>" +
      (opts.foot ? "<tfoot></tfoot>" : "") +
      "</table></div>";
    const tbody = el.querySelector("tbody");
    const shown = () => {
      const q = st.q.trim().toLowerCase();
      let rows = opts.rows.filter((r) => {
        for (const k in st.facets) if (st.facets[k] && String(facetCols[k].value(r) ?? "") !== st.facets[k]) return false;
        return !q || opts.cols.some((c) => String(c.value(r) ?? "").toLowerCase().includes(q));
      });
      if (st.sort) {
        const c = opts.cols[st.sort.i];
        rows = rows.slice().sort((a, b) => {
          const va = c.value(a), vb = c.value(b);
          const na = va == null || va === "", nb = vb == null || vb === "";
          if (na && nb) return 0;
          if (na) return 1;
          if (nb) return -1;
          const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
          return st.sort.dir === "asc" ? cmp : -cmp;
        });
      }
      return rows;
    };
    const draw = () => {
      const rows = shown();
      tbody.innerHTML = rows.length
        ? rows
            .map((r, i) => {
              const cls = [opts.onRow ? "click" : "", opts.rowClass ? opts.rowClass(r) : ""].join(" ");
              const main = '<tr class="' + cls + '" data-i="' + i + '">' + opts.cols.map((c) => '<td class="' + (c.num ? "r num" : "") + (c.wrap ? " wrap" : "") + '">' + (c.html ? c.html(r) : esc(c.value(r))) + "</td>").join("") + "</tr>";
              return main + (opts.after ? opts.after(r) : "");
            })
            .join("")
        : '<tr><td colspan="' + opts.cols.length + '" class="muted" style="text-align:center;padding:20px">Nothing to show.</td></tr>';
      el.querySelector(".count").textContent = rows.length === opts.rows.length ? rows.length + " rows" : rows.length + " of " + opts.rows.length;
      el.querySelectorAll("th").forEach((th) => (th.querySelector(".arr").textContent = st.sort && st.sort.i == th.dataset.s ? (st.sort.dir === "asc" ? " ▲" : " ▼") : ""));
      if (opts.foot) el.querySelector("tfoot").innerHTML = opts.foot(rows);
      tbody._rows = rows;
    };
    el.addEventListener("input", (e) => {
      if (e.target.matches("[data-q]")) (st.q = e.target.value), draw();
    });
    el.addEventListener("change", (e) => {
      if (e.target.matches("[data-f]")) (st.facets[e.target.dataset.f] = e.target.value), draw();
    });
    el.addEventListener("click", (e) => {
      const th = e.target.closest("th[data-s]");
      if (th) {
        const i = Number(th.dataset.s);
        st.sort = st.sort && st.sort.i === i ? { i, dir: st.sort.dir === "asc" ? "desc" : "asc" } : { i, dir: opts.cols[i].num ? "desc" : "asc" };
        return draw();
      }
      if (e.target.closest("[data-csv]")) return downloadCsv(opts.csv || "export", opts.cols, shown());
      const tr = e.target.closest("tr[data-i]");
      if (tr && opts.onRow && !e.target.closest("a")) opts.onRow(tbody._rows[Number(tr.dataset.i)], tr);
    });
    draw();
    return { redraw: draw };
  }

  // ---------------------------------------------------------------- charts
  function stackedBars(el, rows, series, opt) {
    opt = opt || {};
    const W = el.clientWidth || 800, H = opt.height || 260, L = 56, B = 22, T = 18, R = 8;
    const totals = rows.map((r) => series.reduce((a, s) => a + (r[s.key] || 0), 0) + (opt.projectedKey ? r[opt.projectedKey] || 0 : 0));
    const max = Math.max(1, ...totals);
    const step = Math.pow(10, Math.floor(Math.log10(max)));
    const nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((v) => max / v <= 5) || step * 10;
    const top = Math.ceil(max / nice) * nice;
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const bw = Math.min(30, ((W - L - R) / rows.length) * 0.62);
    const x = (i) => L + ((W - L - R) / rows.length) * (i + 0.5);
    let s = '<svg width="' + W + '" height="' + H + '" role="img">';
    for (let v = 0; v <= top + 1e-9; v += nice) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (opt.fmt ? opt.fmt(v) : v) + "</text>";
    rows.forEach((r, i) => {
      let acc = 0;
      const parts = series.map((sr, j) => ({ key: sr.key, v: r[sr.key] || 0, color: opt.colors ? opt.colors[j] : colorFor(sr, j) }));
      if (opt.projectedKey) parts.push({ key: opt.projectedKey, v: r[opt.projectedKey] || 0, proj: true });
      parts.forEach((p) => {
        if (p.v <= 0) return;
        const y0 = y(acc), y1 = y(acc + p.v);
        s += p.proj
          ? '<rect x="' + (x(i) - bw / 2) + '" y="' + y1 + '" width="' + bw + '" height="' + Math.max(0, y0 - y1) + '" fill="var(--ink)" fill-opacity="0.06" stroke="var(--ink-2)" stroke-dasharray="3 2" rx="3"/>'
          : '<rect x="' + (x(i) - bw / 2) + '" y="' + y1 + '" width="' + bw + '" height="' + Math.max(0, y0 - y1 - 1) + '" fill="' + p.color + '"/>';
        acc += p.v;
      });
      if (opt.labels && totals[i] > 0) s += '<text x="' + x(i) + '" y="' + (y(totals[i]) - 5) + '" text-anchor="middle" style="fill:var(--ink-2);font-size:10px">' + opt.fmt(totals[i]) + "</text>";
      s += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(opt.xlabel ? opt.xlabel(r, i) : "") + "</text>";
      s += '<rect class="hit" data-i="' + i + '" x="' + (x(i) - (W - L - R) / rows.length / 2) + '" y="' + T + '" width="' + (W - L - R) / rows.length + '" height="' + (H - T - B) + '" fill="transparent"/>';
    });
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="var(--line-strong)"/></svg>';
    el.innerHTML = s;
    if (opt.tip) {
      el.querySelectorAll(".hit").forEach((h) => {
        h.addEventListener("mousemove", (e) => showTip(opt.tip(rows[Number(h.dataset.i)], Number(h.dataset.i)), e));
        h.addEventListener("mouseleave", hideTip);
      });
    }
  }

  // ---------------------------------------------------------------- views
  const K = D.kpis;
  const views = {
    overview() {
      const rec = D.revenue.rec;
      const c = D.concentration;
      const topOrg = D.orgs.find((o) => o.name !== "Unattributed");
      const mx = Math.max(c.top.length ? c.top[0].share : 0, c.rest.share, 0.0001);
      return {
        html:
          '<h1>Overview</h1><p class="lead">' + K.billedClients + " billed clients this year. Billing is calendar-YTD; status comes from shifts as of the data date.</p>" +
          '<div class="grid kpis">' +
          kpi("YTD billing", moneyK(K.ytdBilling), money(K.ytdBilling, 2)) +
          kpi("YTD gross margin", moneyK(K.grossMargin), pct(K.grossMarginPct, 1) + " of billing") +
          kpi("Billed hours", num(K.billedHours), num(K.ytdBilling / K.billedHours, 2) + " avg $/hr") +
          kpi("Active clients", K.activeClients, K.atRisk + " at risk · " + K.scheduledNotStarted + " starting soon") +
          kpi("Churned this year", K.churnedYtd, "no shift in 21+ days, nothing scheduled") +
          kpi("Projected next " + D.meta.settings.projection_days + " days", moneyK(K.projectedNext), "scheduled hours × client $/hr") +
          kpi("Projected full year", moneyK(K.ytdBilling + K.projectedRest), "YTD + " + moneyK(K.projectedRest) + " scheduled to Dec 31") +
          "</div>" +
          '<div class="callout"><b>Key points.</b> ' +
          esc(topOrg ? topOrg.name : "") + " is the largest referral source (" + money(topOrg ? topOrg.ytdBilling : 0) + "). The top client is <b>" + pct(c.top1, 1) + "</b> of YTD billing; the top 5 are " + pct(c.top5, 1) + ". " +
          "<b>" + money(K.unattributedBilling) + "</b> (" + pct(K.unattributedBilling / K.ytdBilling, 1) + ") of billing has no referral source yet; " + K.pendingReview + " likely matches are awaiting confirmation." +
          "</div>" +
          '<div class="grid two"><section class="card"><header><div><h2>Estimated monthly revenue by referral source</h2><p>Completed actual hours × each client\'s YTD $/hr. Dashed = scheduled shifts (projection). Hover a bar for detail.</p></div><div class="seg noprint" id="revmode"><button data-m="org" class="on">By org</button><button data-m="cat">By channel</button></div></header><div class="body"><div id="revchart"></div><ul class="legend" id="revlegend"></ul>' +
          '<p class="note" style="margin-top:10px">Reconciliation: estimated ' + money(rec.estimated) + " vs. billed " + money(rec.actualYtd) + " (" + pct(rec.diff / rec.actualYtd, 2) + ").</p></div></section>" +
          '<section class="card"><header><div><h2>Revenue concentration</h2><p>Top client ' + pct(c.top1, 1) + " · top 5 " + pct(c.top5, 1) + " · top 10 " + pct(c.top10, 1) + " of YTD billing</p></div></header><div class=\"body bars\">" +
          c.top.map((r) => '<div class="row"><a data-client="' + r.id + '">' + esc(r.name) + '</a><div class="track"><div class="fill" style="width:' + (r.share / mx) * 100 + "%;background:" + (r.share > 0.2 ? "var(--critical)" : "var(--s1)") + '"></div></div><div class="num ink2" style="text-align:right">' + pct(r.share, 1) + ' <span class="muted">' + money(r.billing) + "</span></div></div>").join("") +
          '<div class="row"><span class="muted">All other ' + c.rest.count + '</span><div class="track"><div class="fill" style="width:' + (c.rest.share / mx) * 100 + '%;background:var(--s-other)"></div></div><div class="num ink2" style="text-align:right">' + pct(c.rest.share, 1) + "</div></div>" +
          '<p class="note">Bars over 20% are red: losing that client would cut revenue by that share.</p></div></section></div>',
        mount() {
          const draw = (mode) => {
            const d = D.revenue[mode];
            const asOfMonth = D.meta.asOf.slice(0, 7);
            stackedBars(document.getElementById("revchart"), d.rows, d.series, {
              projectedKey: "projected",
              fmt: moneyK,
              labels: true,
              xlabel: (r) => month(r.month),
              tip: (r) =>
                "<b>" + month(r.month) + (r.month > asOfMonth ? " (projected)" : r.month === asOfMonth ? " (partial + projected)" : "") + "</b>" +
                d.series.map((s, i) => (r[s.key] > 0 ? '<div class="row"><span><span class="sw" style="background:' + colorFor(s, i) + '"></span> ' + esc(s.name) + '</span><span class="num">' + money(r[s.key]) + "</span></div>" : "")).join("") +
                (r.projected > 0 ? '<div class="row ink2"><span><span class="sw dash"></span> Scheduled</span><span class="num">' + money(r.projected) + "</span></div>" : ""),
            });
            document.getElementById("revlegend").innerHTML =
              d.series.map((s, i) => '<li><span class="sw" style="background:' + colorFor(s, i) + '"></span>' + esc(s.name) + ' <span class="muted num">' + moneyK(s.total) + "</span></li>").join("") + '<li><span class="sw dash"></span>Scheduled (projected)</li>';
          };
          draw("org");
          document.getElementById("revmode").addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            document.querySelectorAll("#revmode button").forEach((x) => x.classList.toggle("on", x === b));
            draw(b.dataset.m);
          });
        },
      };
    },

    sources() {
      return {
        html:
          '<h1>Referral Sources</h1><p class="lead">Where clients and revenue come from. Click an organization to see its contacts and clients. Billing follows each client\'s attributed source; referral counts follow the tracker.</p>' +
          '<section class="card"><div id="srctbl"></div></section><section class="card"><header><div><h2>By channel</h2></div></header><div id="cattbl"></div></section>' +
          '<p class="note">Conversion = converted ÷ referrals. Active now = active or at-risk clients. Median days = referral date to first completed shift. Compound sources credit the first-listed source. Unattributed = billing clients with no matched referral yet.</p>',
        mount() {
          const cols = (first, withChannel) => [
            { label: first, value: (r) => r.name, html: (r) => (r._sub ? '<span class="ink2" style="padding-left:16px">' + esc(r.name) + "</span>" : "<b>" + esc(r.name) + "</b>" + (r.contacts && r.contacts.length ? ' <span class="muted">▸</span>' : "")) },
            ...(withChannel ? [{ label: "Channel", value: (r) => r.category, facet: true }] : []),
            { label: "Referrals", value: (r) => r.referrals, num: true },
            { label: "Converted", value: (r) => r.converted, num: true },
            { label: "Conv. %", value: (r) => r.conversion, html: (r) => pct(r.conversion), num: true },
            { label: "Open", value: (r) => r.open + r.scheduled, num: true },
            { label: "YTD billing", value: (r) => r.ytdBilling, html: (r) => money(r.ytdBilling), num: true },
            { label: "Gross margin", value: (r) => r.grossMargin, html: (r) => money(r.grossMargin), num: true },
            { label: "Avg / client", value: (r) => r.avgBillingPerClient, html: (r) => money(r.avgBillingPerClient), num: true },
            { label: "Active now", value: (r) => r.activeNow, num: true },
            { label: "Next 30d (proj.)", value: (r) => r.projectedNext, html: (r) => money(r.projectedNext), num: true },
            { label: "Median days to start", value: (r) => r.medianDaysToStart, html: (r) => num(r.medianDaysToStart), num: true },
            { label: "Last referral", value: (r) => r.lastReferral, html: (r) => date(r.lastReferral), num: true },
          ];
          const open = new Set();
          const t = table(document.getElementById("srctbl"), {
            rows: D.orgs,
            cols: cols("Organization", true),
            sort: { i: 6, dir: "desc" },
            csv: "referral-sources",
            onRow: (r) => {
              open.has(r.key) ? open.delete(r.key) : open.add(r.key);
              t.redraw();
            },
            after: (r) => {
              if (!open.has(r.key)) return "";
              const contacts = r.contacts.length > 1 || (r.contacts[0] && r.contacts[0].name !== "(contact not specified)") ? r.contacts : [];
              const cl = r.clients.map((id) => byId.get(id)).sort((a, b) => (b.billing || -1) - (a.billing || -1));
              return (
                '<tr class="sub"><td colspan="13" style="white-space:normal;padding:10px 16px"><div class="grid" style="grid-template-columns:1fr 1fr">' +
                (contacts.length
                  ? '<div style="grid-column:1/-1"><table class="mini"><tr><th>Contact</th><th class="r">Referrals</th><th class="r">Converted</th><th class="r">Conv. %</th><th class="r">YTD billing</th><th class="r">Active now</th><th class="r">Last referral</th></tr>' +
                    contacts.map((c) => "<tr><td>" + esc(c.name) + '</td><td class="r num">' + c.referrals + '</td><td class="r num">' + c.converted + '</td><td class="r num">' + pct(c.conversion) + '</td><td class="r num">' + money(c.ytdBilling) + '</td><td class="r num">' + c.activeNow + '</td><td class="r num">' + date(c.lastReferral) + "</td></tr>").join("") +
                    "</table></div>"
                  : "") +
                '<div style="grid-column:1/-1"><b>Clients (' + cl.length + ")</b><table class=\"mini\">" +
                cl.map((c) => '<tr><td><a data-client="' + c.id + '">' + esc(c.name) + "</a>" + (c.contact ? ' <span class="muted">· ' + esc(c.contact) + "</span>" : "") + "</td><td>" + badge(c.status) + '</td><td class="r num ink2">' + date(c.first) + "–" + date(c.last) + '</td><td class="r num">' + money(c.billing) + "</td></tr>").join("") +
                "</table></div></div></td></tr>"
              );
            },
            foot: (rows) =>
              "<tr><td>Total</td><td></td><td class=\"r num\">" + rows.reduce((a, r) => a + r.referrals, 0) + '</td><td class="r num">' + rows.reduce((a, r) => a + r.converted, 0) + '</td><td></td><td class="r num">' + rows.reduce((a, r) => a + r.open + r.scheduled, 0) + '</td><td class="r num">' + money(rows.reduce((a, r) => a + r.ytdBilling, 0)) + '</td><td class="r num">' + money(rows.reduce((a, r) => a + r.grossMargin, 0)) + '</td><td></td><td class="r num">' + rows.reduce((a, r) => a + r.activeNow, 0) + '</td><td class="r num">' + money(rows.reduce((a, r) => a + r.projectedNext, 0)) + "</td><td></td><td></td></tr>",
          });
          table(document.getElementById("cattbl"), { rows: D.categories, cols: cols("Channel", false), sort: { i: 5, dir: "desc" }, csv: "referral-channels", search: false });
        },
      };
    },

    clients() {
      return {
        html: '<h1>Clients</h1><p class="lead">Every client this year, plus shift-only clients not billed yet. Click a client for weekly hours, shifts, caregivers and referral notes.</p><section class="card"><div id="cltbl"></div></section>',
        mount() {
          table(document.getElementById("cltbl"), {
            rows: clients,
            sort: { i: 8, dir: "desc" },
            csv: "clients",
            maxHeight: "calc(100vh - 200px)",
            onRow: (r) => openClient(r.id),
            cols: [
              { label: "Client", value: (r) => r.name, html: (r) => "<b>" + esc(r.name) + "</b>" },
              { label: "Status", value: (r) => r.status, html: (r) => '<span title="' + esc(r.why) + '">' + badge(r.status) + "</span>", facet: true },
              { label: "Referral org", value: (r) => r.org, html: (r) => '<span class="' + (r.org === "Unattributed" ? "muted" : "") + '">' + esc(r.org) + "</span>" + (r.pendingFrom.length ? ' <span class="pill">match pending</span>' : ""), facet: true },
              { label: "Contact", value: (r) => r.contact },
              { label: "Payer", value: (r) => r.payer, facet: true },
              { label: "First shift", value: (r) => r.first, html: (r) => date(r.first), num: true },
              { label: "Last shift", value: (r) => r.last, html: (r) => date(r.last), num: true },
              { label: "Tenure (d)", value: (r) => r.tenure, num: true },
              { label: "YTD billing", value: (r) => r.billing, html: (r) => money(r.billing), num: true },
              { label: "Margin %", value: (r) => r.gmPct, html: (r) => pct(r.gmPct, 1), num: true },
              { label: "Billed hrs", value: (r) => r.billedHours, html: (r) => num(r.billedHours, 1), num: true },
              { label: "Avg wk hrs (4 wk)", value: (r) => r.avgWeekly, html: (r) => num(r.avgWeekly, 1), num: true },
              { label: "Sched. next 4 wk", value: (r) => r.next4w, html: (r) => num(r.next4w, 1), num: true },
              { label: "Client cancels", value: (r) => r.cancels, num: true },
              { label: "Caregivers", value: (r) => r.cgs.length, num: true },
              { label: "Churn reason", value: (r) => r.churn },
            ],
          });
        },
      };
    },

    retention() {
      const co = D.cohorts;
      const shade = (r) => (r == null ? "transparent" : "color-mix(in oklab, var(--s1) " + (Math.round(r * 70) + 8) + "%, var(--surface))");
      return {
        html:
          '<h1>Retention</h1><p class="lead">Who kept going and who dropped off. Rows are clients sorted by first shift; columns are weeks of the year. Darker = more completed hours. Dashed = scheduled. Hover for detail; click a name to open the client.</p>' +
          '<section class="card"><div class="body"><div class="legend" style="margin:0 0 8px">Hours/week: ' + ["0", "≤4", "≤10", "≤20", "≤40", "≤80", ">80"].map((l, i) => '<span><span class="sw" style="background:var(--heat-' + i + ')"></span> ' + l + "</span>").join(" ") + '</div><div class="tbl-wrap" style="max-height:600px" id="heat"></div></div></section>' +
          '<div class="grid two"><section class="card"><header><div><h2>Start-month cohorts</h2><p>Share of clients still served N days after their first shift (only once that many days have passed).</p></div></header><div class="body"><table class="mini"><tr><th>Started</th><th class="r">Clients</th><th class="r">Active now</th>' +
          co.checkpoints.map((k) => '<th class="r">' + k + " d</th>").join("") + "</tr>" +
          co.rows.map((r) => "<tr><td>" + month(r.month) + '</td><td class="r num">' + r.size + '</td><td class="r num">' + r.stillActive + "</td>" + r.points.map((p) => '<td class="r num">' + (p.rate == null ? '<span class="muted">–</span>' : '<span title="' + p.retained + " of " + p.eligible + '" style="display:inline-block;min-width:48px;padding:1px 6px;border-radius:4px;background:' + shade(p.rate) + '">' + pct(p.rate) + "</span>") + "</td>").join("") + "</tr>").join("") +
          '</table></div></section><section class="card"><header><div><h2>Tenure distribution</h2><p>Clients by length of service.</p></div></header><div class="body"><div id="tenure"></div><ul class="legend"><li><span class="sw" style="background:var(--s1)"></span>Ongoing</li><li><span class="sw" style="background:var(--s2)"></span>Ended (churned)</li></ul>' +
          '<table class="mini" style="margin-top:8px"><tr><th>Tenure</th><th class="r">Ongoing</th><th class="r">Ended</th><th class="r">YTD billing</th></tr>' +
          D.tenure.map((t) => "<tr><td>" + esc(t.bucket) + '</td><td class="r num">' + t.ongoing + '</td><td class="r num">' + t.ended + '</td><td class="r num">' + money(t.billing) + "</td></tr>").join("") +
          "</table></div></section></div>" +
          '<section class="card"><header><div><h2>Churn reasons by referral org</h2><p>Churned clients. "(from notes)" reasons are suggestions, not confirmed.</p></div></header><div class="body tbl-wrap"><table class="mini"><tr><th>Referral org</th>' +
          D.churn.reasons.map((r) => '<th class="r">' + esc(r) + "</th>").join("") + '<th class="r">Total</th></tr>' +
          D.churn.rows.map((r) => "<tr><td>" + esc(r.org) + "</td>" + D.churn.reasons.map((k) => '<td class="r num">' + (r.counts[k] || "") + "</td>").join("") + '<td class="r num"><b>' + r.total + "</b></td></tr>").join("") +
          "</table></div></section>",
        mount() {
          const bins = [0, 4, 10, 20, 40, 80];
          const heat = (h) => (h <= 0 ? 0 : Math.min(6, bins.findIndex((b, i) => h > b && (i === bins.length - 1 || h <= bins[i + 1])) + 1));
          const rows = D.heat.map((id) => byId.get(id));
          let s = '<table class="heat"><thead><tr><th style="text-align:left">Client</th>' + D.weeks.map((w, i) => "<th>" + (w.slice(8, 10) <= "07" ? new Date(w + "T12:00:00Z").toLocaleDateString("en-US", { month: "narrow", timeZone: "UTC" }) : i === D.asOfWeekIdx ? "▾" : "") + "</th>").join("") + '<th style="text-align:left;padding-left:8px">Status</th></tr></thead><tbody>';
          rows.forEach((c) => {
            s += '<tr><td class="n"><a data-client="' + c.id + '">' + esc(c.name) + "</a></td>";
            c.weekly.forEach((w, i) => {
              const bg = w[0] > 0 ? "var(--heat-" + heat(w[0]) + ")" : w[1] > 0 ? "var(--heat-sched)" : "var(--heat-0)";
              s += '<td class="c" data-c="' + c.id + '" data-w="' + i + '" style="background:' + bg + (w[0] === 0 && w[1] > 0 ? ";outline:1px dashed var(--ink-2);outline-offset:-1px" : "") + '"></td>';
            });
            s += '<td style="padding-left:8px;white-space:nowrap;font-size:11px">' + badge(c.status) + "</td></tr>";
          });
          const el = document.getElementById("heat");
          el.innerHTML = s + "</tbody></table>";
          el.addEventListener("mousemove", (e) => {
            const td = e.target.closest("td.c");
            if (!td) return hideTip();
            const c = byId.get(Number(td.dataset.c)), w = c.weekly[Number(td.dataset.w)];
            showTip("<b>" + esc(c.name) + "</b><br>Week of " + date(D.weeks[Number(td.dataset.w)]) + "<br>" + (w[0] ? num(w[0], 1) + " h completed" : "") + (w[1] ? num(w[1], 1) + " h scheduled" : "") + (!w[0] && !w[1] ? "no hours" : ""), e);
          });
          el.addEventListener("mouseleave", hideTip);
          const tEl = document.getElementById("tenure");
          stackedBars(tEl, D.tenure, [{ key: "ongoing" }, { key: "ended" }], { height: 190, colors: ["var(--s1)", "var(--s2)"], fmt: (v) => num(v), labels: true, xlabel: (r) => r.bucket, tip: (r) => "<b>" + esc(r.bucket) + "</b><br>Ongoing: " + r.ongoing + "<br>Ended: " + r.ended });
        },
      };
    },

    pipeline() {
      const lb = D.lostByOrg;
      const overdue = D.open.filter((r) => r.overdue).length;
      return {
        html:
          '<h1>Pipeline</h1><p class="lead">' + D.open.filter((r) => r.status === "Open").length + " open referrals, " + overdue + " overdue for follow-up, " + D.open.filter((r) => r.status === "Scheduled").length + ' scheduled to start. Follow-up dates are read from the tracker notes; the phrase is shown so it can be checked. Click a row for the full notes.</p>' +
          '<section class="card"><header><div class="seg noprint" id="ptab"><button data-t="open" class="on">Open &amp; scheduled (' + D.open.length + ')</button><button data-t="lost">Lost (' + D.lost.length + ")</button></div></header><div id=\"ptbl\"></div></section>" +
          '<section class="card"><header><div><h2>Why referrals were lost, by source</h2><p>Read from note keywords. "Unreachable" includes leads with no activity for ' + D.meta.settings.stale_referral_days + '+ days.</p></div></header><div class="body tbl-wrap"><table class="mini"><tr><th>Source</th>' +
          lb.reasons.map((r) => '<th class="r">' + esc(r) + "</th>").join("") + '<th class="r">Total</th></tr>' +
          lb.rows.map((r) => "<tr><td>" + esc(r.org) + "</td>" + lb.reasons.map((k) => '<td class="r num">' + (r.counts[k] || "") + "</td>").join("") + '<td class="r num"><b>' + r.total + "</b></td></tr>").join("") +
          "<tr><td><b>All</b></td>" + lb.reasons.map((k) => '<td class="r num"><b>' + lb.totals[k] + "</b></td>").join("") + '<td class="r num"><b>' + Object.values(lb.totals).reduce((a, b) => a + b, 0) + "</b></td></tr></table></div></section>",
        mount() {
          const openNotes = new Set();
          const after = (r) => (openNotes.has(r) ? '<tr class="sub"><td colspan="8" style="white-space:pre-wrap;padding:10px 16px">' + esc(r.notes || "No notes.") + (r.clients ? '\n<span class="muted">Linked client: ' + esc(r.clients) + "</span>" : "") + (r.evidence ? '\n<span class="muted">Status evidence: ' + esc(r.evidence) + "</span>" : "") + "</td></tr>" : "");
          const toggle = (t) => (r) => {
            openNotes.has(r) ? openNotes.delete(r) : openNotes.add(r);
            t.redraw();
          };
          const draw = (which) => {
            const el = document.getElementById("ptbl");
            let t;
            if (which === "open")
              t = table(el, {
                rows: D.open,
                csv: "pipeline-open",
                sort: { i: 0, dir: "asc" },
                maxHeight: "60vh",
                rowClass: (r) => (r.overdue ? "overdue" : ""),
                onRow: (r) => toggle(t)(r),
                after,
                cols: [
                  { label: "Next follow-up", value: (r) => r.fu, html: (r) => (r.fu ? '<span class="' + (r.overdue ? "crit" : "") + '">' + (r.overdue ? "⚠ " : "") + date(r.fu) + '</span><div class="muted" style="font-size:11px;white-space:normal;max-width:200px">“' + esc(r.phrase) + "”</div>" : '<span class="muted">none set</span>') },
                  { label: "Referral", value: (r) => r.name, html: (r) => "<b>" + esc(r.name) + "</b>" + (r.status === "Scheduled" ? '<div class="ink2" style="font-size:11px">scheduled to start</div>' : "") + (r.pending ? ' <span class="pill">match pending</span>' : "") },
                  { label: "Source", value: (r) => r.org, html: (r) => esc(r.org) + (r.contact ? '<div class="ink2" style="font-size:11px">' + esc(r.contact) + "</div>" : ""), facet: true },
                  { label: "Phone", value: (r) => r.phone },
                  { label: "Family contact", value: (r) => r.family, wrap: true },
                  { label: "Last activity", value: (r) => r.last, html: (r) => date(r.last), num: true },
                  { label: "Latest note", value: (r) => r.note, wrap: true },
                  { label: "Referred", value: (r) => r.date, html: (r) => date(r.date), num: true },
                ],
              });
            else
              t = table(el, {
                rows: D.lost,
                csv: "pipeline-lost",
                sort: { i: 4, dir: "desc" },
                maxHeight: "60vh",
                onRow: (r) => toggle(t)(r),
                after,
                cols: [
                  { label: "Referral", value: (r) => r.name, html: (r) => "<b>" + esc(r.name) + "</b>" },
                  { label: "Source", value: (r) => r.org, facet: true },
                  { label: "Lost reason", value: (r) => r.reason, facet: true },
                  { label: "Why (from notes)", value: (r) => r.evidence, wrap: true },
                  { label: "Last activity", value: (r) => r.last, html: (r) => date(r.last), num: true },
                  { label: "Referred", value: (r) => r.date, html: (r) => date(r.date), num: true },
                ],
              });
          };
          draw("open");
          document.getElementById("ptab").addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            document.querySelectorAll("#ptab button").forEach((x) => x.classList.toggle("on", x === b));
            draw(b.dataset.t);
          });
        },
      };
    },

    routes() {
      const R = D.routes;
      const stop = new Map(R.stops.map((s) => [s.id, s]));
      const due = R.stops.filter((s) => s.nextDue && s.nextDue <= R.today).length;
      const clock = (t) => ((Math.floor(t / 60) + 11) % 12) + 1 + ":" + String(Math.floor(t % 60)).padStart(2, "0") + (t >= 720 ? " PM" : " AM");
      const visits = (n) => n + (n === 1 ? " visit" : " visits");
      const refs = (n) => n + (n === 1 ? " referral" : " referrals");
      return {
        html:
          '<h1>Routes</h1><p class="lead">Who to visit next, and in what order. The CRM and the planner work together: referrals in the CRM move a stop up, and visits that lead nowhere move it down.</p>' +
          (R.stops.length
            ? '<section class="card"><header><div><h2>Suggested day for ' + longDate(R.today) + '</h2><p>Picks stops that are due and close together, then puts them in driving order.</p></div><select id="rtzone" class="inp" aria-label="Area">' +
              R.days.map((d, i) => '<option value="' + i + '">' + esc(d.zone || "All areas") + "</option>").join("") +
              '</select></header><div class="body" id="rtday"></div></section><section class="card"><header><div><h2>Your stops</h2><p>' + R.stops.length + " stops, " + due + ' due. Click one to see why it has that schedule.</p></div></header><div id="rttbl"></div></section>' +
              '<p class="note">Read-only copy. In the app you add stops, log visits, set appointments and change the day. Drive times are estimates from distance, not live traffic.</p>'
            : '<section class="card"><div class="body muted">No stops yet. Add them on the Routes page in the app.</div></section>'),
        mount() {
          if (!R.stops.length) return;
          const pick = document.getElementById("rtzone");
          const row = (time, what, drive) => '<tr><td class="num" style="white-space:nowrap">' + time + "</td><td>" + what + '</td><td class="r num ink2">' + drive + "</td></tr>";
          const draw = () => {
            const p = R.days[Number(pick.value)].plan;
            let lunch = p.lunch;
            const out = [];
            p.legs.forEach((l) => {
              const s = stop.get(l.id);
              if (lunch !== null && lunch <= l.arrive) out.push(row(clock(lunch), '<span class="muted">Lunch</span>', "")), (lunch = null);
              out.push(row(clock(l.arrive), "<b>" + esc(s.name) + '</b> <span class="pill">' + esc(s.tier) + '</span><div class="muted">' + refs(s.referrals) + ", " + visits(s.visits.length) + ". " + esc(s.why) + "</div>", l.drive + " min"));
            });
            document.getElementById("rtday").innerHTML = p.legs.length
              ? '<table class="mini"><tr><th>Arrive</th><th>Stop</th><th class="r">Drive</th></tr>' + out.join("") + row(clock(p.home), '<span class="muted">Back at the start</span>', "") + '</table><p class="note">About ' + p.miles + " miles.</p>"
              : '<p class="muted">Nothing is due in this area.</p>';
          };
          pick.addEventListener("change", draw);
          draw();
          const open = new Set();
          const t = table(document.getElementById("rttbl"), {
            rows: R.stops,
            csv: "route-stops",
            sort: { i: 4, dir: "desc" },
            onRow: (r) => {
              open.has(r.id) ? open.delete(r.id) : open.add(r.id);
              t.redraw();
            },
            after: (r) =>
              open.has(r.id)
                ? '<tr class="sub"><td colspan="8" style="white-space:normal;padding:10px 16px"><b>' + esc(r.tier) + ":</b> " + esc(r.why) + '<div class="ink2">' +
                  (r.source ? "Linked to " + esc(r.source) + " in the CRM. " + (r.lastReferral ? "Last referral " + date(r.lastReferral) + ". " : "") : "Not linked to a referral source yet. ") +
                  "Allow " + r.allow + " min" + (r.learned ? ", learned from logged visits." : ", the default until two visits are timed.") + "</div>" +
                  (r.visits.length ? '<table class="mini">' + r.visits.map((v) => '<tr><td class="num">' + date(v.day) + "</td><td>" + esc(v.outcome) + (v.note ? ": " + esc(v.note) : "") + '</td><td class="r num">' + (v.minutes ? v.minutes + " min" : "") + "</td></tr>").join("") + "</table>" : "") + "</td></tr>"
                : "",
            cols: [
              { label: "Stop", value: (r) => r.name, html: (r) => "<b>" + esc(r.name) + "</b>" },
              { label: "Area", value: (r) => r.zone, facet: true },
              { label: "Tier", value: (r) => r.tier, html: (r) => '<span class="pill" title="' + esc(r.why) + '">' + esc(r.tier) + "</span>", facet: true },
              { label: "Visits", value: (r) => r.visits.length, num: true },
              { label: "Referrals", value: (r) => r.referrals, num: true },
              { label: "See every", value: (r) => r.every, html: (r) => (r.every ? r.every + " days" : "not routed"), num: true },
              { label: "Last visit", value: (r) => r.lastVisit, html: (r) => (r.lastVisit ? date(r.lastVisit) : "never"), num: true },
              { label: "Next due", value: (r) => r.nextDue, html: (r) => (!r.nextDue ? '<span class="muted">not routed</span>' : r.nextDue <= R.today ? '<span class="crit">due</span>' : date(r.nextDue)), num: true },
            ],
          });
        },
      };
    },

    questions() {
      const q = D.dq;
      return {
        html:
          '<h1>Open questions</h1><p class="lead">Items still being confirmed. Numbers elsewhere will shift slightly as these are resolved.</p>' +
          '<div class="grid two"><section class="card"><header><div><h2>Billing clients with no referral source</h2><p>' + q.unattributed.length + " clients, " + money(K.unattributedBilling) + " (" + pct(K.unattributedBilling / K.ytdBilling, 1) + ' of YTD)</p></div></header><div class="body"><table class="mini"><tr><th>Client</th><th class="r">YTD billing</th><th class="r">Served</th></tr>' +
          q.unattributed.map((c) => '<tr><td><a data-client="' + c.id + '">' + esc(c.name) + "</a>" + (c.pending ? ' <span class="pill">possible match</span>' : "") + '</td><td class="r num">' + money(c.billing) + '</td><td class="r num ink2">' + date(c.first) + "–" + date(c.last) + "</td></tr>").join("") +
          "</table></div></section>" +
          '<section class="card"><header><div><h2>Likely matches awaiting confirmation</h2><p>Tracker rows that probably belong to a billing client.</p></div></header><div class="body">' +
          q.review.map((r) => '<div style="margin-bottom:10px"><b>' + esc(r.name) + '</b> <span class="ink2">· ' + esc(r.org) + " · referred " + (date(r.date) || "no date") + (r.start ? " · “" + esc(r.start) + "”" : "") + "</span>" + r.suggestions.map((s) => '<div style="padding-left:12px;font-size:12px">→ <b>' + esc(s.client) + "</b> " + (s.owner ? '<span class="pill">owner\'s list</span> ' : "") + '<span class="muted">' + pct(s.conf) + " · " + esc(s.evidence) + "</span></div>").join("") + "</div>").join("") +
          "</div></section></div>" +
          '<section class="card"><header><div><h2>Other findings</h2></div></header><div class="body"><ul style="margin:0;padding-left:18px">' + q.findings.map((f) => "<li>" + esc(f) + "</li>").join("") + "</ul></div></section>",
      };
    },
  };

  function kpi(l, v, s) {
    return '<div class="kpi"><div class="l">' + esc(l) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + "</div></div>";
  }

  // ---------------------------------------------------------------- client drawer
  function openClient(id) {
    const c = byId.get(id);
    if (!c) return;
    const bg = document.createElement("div");
    bg.className = "drawer-bg";
    const cancels = c.shifts.filter((s) => /Cancel|No Show|Open Shift/.test(s[2]));
    bg.innerHTML =
      '<aside class="drawer"><header><div><div style="font-size:18px;font-weight:600">' + esc(c.name) + '</div><div class="ink2" style="font-size:12px">' + badge(c.status) + " · " + esc(c.why) + (c.payer ? " · " + esc(c.payer) : "") + '</div></div><button class="btn" data-close>Close</button></header><div class="inner">' +
      '<div class="minis">' +
      mini("YTD billing", money(c.billing)) + mini("Gross margin", c.gm != null ? money(c.gm) + " · " + pct(c.gmPct, 1) : "") + mini("Billed / actual hrs", (c.billedHours != null ? num(c.billedHours, 1) + " / " : "") + num(c.actualHours, 1)) + mini("$/hr", money(c.rate, 2)) + mini("First → last shift", (date(c.first) || "–") + " → " + (date(c.last) || "–")) + mini("Avg wk hrs (4 wk)", num(c.avgWeekly, 1)) + mini("Referral source", c.org + (c.contact ? " / " + c.contact : "")) + mini("Next 30 days (proj.)", money(c.next30)) +
      "</div>" +
      '<section class="card"><header><div><h2>Weekly hours, whole year</h2><p>Solid = completed actual hours; dashed = scheduled (projection).</p></div></header><div class="body"><div id="wk"></div></div></section>' +
      '<section class="card"><header><div><h2>Referral</h2></div></header><div class="body">' +
      (c.refs.length
        ? c.refs.map((r) => "<div><b>" + esc(r.name) + '</b> <span class="ink2">· referred ' + (date(r.date) || "(no date)") + " by " + esc(r.org) + (r.contact ? " / " + esc(r.contact) : "") + ' <span class="muted">(“' + esc(r.source) + '”)</span></span><div class="ink2" style="font-size:12px">' + esc(r.phone) + " " + esc(r.family) + '</div><ol class="timeline">' + r.entries.map((e) => '<li><span class="muted num" style="margin-right:8px">' + (e[0] ? date(e[0]) : "undated") + "</span>" + esc(e[1]) + "</li>").join("") + "</ol></div>").join("")
        : '<p class="muted">No referral row matched yet.' + (c.pendingFrom.length ? " Possible match: " + esc(c.pendingFrom.join(", ")) + "." : "") + "</p>") +
      "</div></section>" +
      '<div class="grid" style="grid-template-columns:1fr 1.5fr"><section class="card"><header><div><h2>Caregivers (' + c.cgs.length + ')</h2></div></header><div class="body"><table class="mini">' + c.cgs.map((g) => "<tr><td>" + esc(g[0]) + '</td><td class="r num">' + g[1] + ' shifts</td><td class="r num ink2">' + num(g[2], 1) + " h</td></tr>").join("") + "</table>" +
      '<h2 style="font-size:13px;margin:14px 0 4px">Cancellations &amp; unfilled (' + cancels.length + ')</h2><table class="mini">' + cancels.map((s) => '<tr><td class="num">' + date(s[0]) + "</td><td>" + esc(s[2]) + '</td><td class="r num ink2">' + num(s[4], 1) + " h</td></tr>").join("") + "</table></div></section>" +
      '<section class="card"><header><div><h2>Shift log (' + c.shifts.length + ')</h2></div></header><div class="body scroll"><table class="mini"><tr><th>Date</th><th>Time</th><th>Status</th><th>Caregiver</th><th class="r">Hours</th></tr>' + c.shifts.slice().reverse().map((s) => '<tr><td class="num">' + date(s[0]) + '</td><td class="num ink2">' + esc(s[1]) + "</td><td>" + esc(s[2]) + "</td><td>" + esc(s[3]) + '</td><td class="r num">' + num(s[4], 2) + "</td></tr>").join("") + "</table></div></section></div>" +
      "</div></aside>";
    document.body.appendChild(bg);
    const close = () => {
      bg.remove();
      hideTip();
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    bg.addEventListener("click", (e) => {
      if (e.target === bg || e.target.closest("[data-close]")) close();
    });
    const rows = c.weekly.map((w, i) => ({ c: w[0] || 0, s: w[1] || 0, week: D.weeks[i] }));
    stackedBars(bg.querySelector("#wk"), rows, [{ key: "c" }], {
      height: 170,
      colors: ["var(--s1)"],
      projectedKey: "s",
      fmt: (v) => num(v),
      xlabel: (r) => (r.week.slice(8, 10) <= "07" ? month(r.week.slice(0, 7)) : ""),
      tip: (r) => "<b>Week of " + date(r.week) + "</b><br>" + (r.c ? "Completed: " + num(r.c, 1) + " h<br>" : "") + (r.s ? "Scheduled: " + num(r.s, 1) + " h" : "") + (!r.c && !r.s ? "No hours" : ""),
    });
  }
  function mini(l, v) {
    return '<div><div class="l">' + esc(l) + '</div><div class="v num">' + esc(v || "–") + "</div></div>";
  }

  // ---------------------------------------------------------------- shell
  const TABS = [["overview", "Overview"], ["sources", "Referral Sources"], ["routes", "Routes"], ["clients", "Clients"], ["retention", "Retention"], ["pipeline", "Pipeline"], ["questions", "Open questions"]];
  let current = (location.hash || "#overview").slice(1);
  function render() {
    if (!views[current]) current = "overview";
    const v = views[current]();
    app.innerHTML =
      '<div class="wrap"><nav class="side"><div class="brand">' + esc(window.__AGENCY__ || "Referral CRM") + '</div><div class="sub">Referral CRM &amp; route planner</div>' +
      TABS.map((t) => '<button data-tab="' + t[0] + '" class="' + (t[0] === current ? "on" : "") + '">' + t[1] + "</button>").join("") +
      '<div class="foot">Snapshot · read-only<br>Data as of ' + longDate(D.meta.asOf) + "<br>Generated " + longDate(D.meta.generated) + '<br><br>Opens offline; makes no network connections.</div></nav><main><div class="topbar"><div><b>Data as of ' + longDate(D.meta.asOf) + "</b> · " + D.meta.year + " calendar YTD · scheduled shifts through " + longDate(D.meta.lastScheduled) + ' are projection</div><div class="conf">Confidential: contains client information</div></div>' +
      v.html +
      "</main></div>";
    if (v.mount) v.mount();
    window.scrollTo(0, 0);
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      current = t.dataset.tab;
      try {
        history.pushState(null, "", "#" + current);
      } catch {
        // Previews (chat, Teams, email) can block address changes; the tab still opens.
      }
      return render();
    }
    const a = e.target.closest("[data-client]");
    if (a) {
      e.preventDefault();
      openClient(Number(a.dataset.client));
    }
  });
  window.addEventListener("popstate", () => {
    current = (location.hash || "#overview").slice(1);
    render();
  });
  window.addEventListener("hashchange", () => {
    const h = (location.hash || "#overview").slice(1);
    if (h !== current) (current = h), render();
  });
  // Redraw charts only when the width really changes (phones fire resize while scrolling).
  let rt, lastW = window.innerWidth;
  window.addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (Math.abs(window.innerWidth - lastW) < 60 || document.querySelector(".drawer-bg")) return;
      lastW = window.innerWidth;
      render();
    }, 250);
  });
  render();
})();
