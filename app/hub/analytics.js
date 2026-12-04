// Home analytics (parts used/bought per week, spending, most-used parts, builds, focus) and
// "buy one part, build more": the missing parts that would make the most ideas buildable.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S, D } = H;
  const KEY = "hub-stats-v1";
  let stats = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } })();
  let measure = "used", loading = false, loadedAt = 0;

  function load() {
    if (loading || !S.online || Date.now() - loadedAt < 20000) return;
    loading = true;
    H.call("GET", "api/stats").then((s) => { stats = s; loadedAt = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} if (H.current === "home") H.refresh(); })
      .catch(() => {}).finally(() => { loading = false; });
  }

  const short = (ymd) => D.parse(ymd).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const nice = (n) => { if (n <= 4) return 4; const p = Math.pow(10, Math.floor(Math.log10(n))); return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((v) => v >= n); };

  // one-measure weekly bar chart, plain HTML so it scales with the card; hover/tap shows the week
  function weekChart(weeks, key, fmt) {
    const max = nice(Math.max(...weeks.map((w) => w[key]), 0));
    const wrap = el("div", "wk");
    const plot = el("div", "wk-plot");
    plot.append(el("span", "wk-max", fmt(max)), el("i", "wk-grid"));
    const tip = el("div", "wk-tip"); tip.hidden = true;
    const bars = el("div", "wk-bars");
    weeks.forEach((w, i) => {
      const v = w[key];
      const col = el("button", "wk-col"); col.type = "button";
      col.setAttribute("aria-label", `Week of ${short(w.week)}: ${fmt(v)}`);
      const bar = el("i", "wk-bar" + (v ? "" : " zero")); bar.style.height = v ? Math.max(3, (v / max) * 100) + "%" : "2px"; bar.style.setProperty("--d", i * 22 + "ms");
      col.append(bar);
      const show = () => {
        tip.replaceChildren(el("small", null, "Week of " + short(w.week)), el("strong", null, fmt(v)));
        if (key !== "spent" && w.spent && key === "bought") tip.append(el("small", null, H.money(w.spent)));
        tip.hidden = false;
        const x = (i + 0.5) / weeks.length;
        tip.style.left = `clamp(0px, calc(${x * 100}% - 55px), calc(100% - 110px))`;
        bars.querySelectorAll(".wk-col").forEach((c) => c.classList.toggle("on", c === col));
      };
      col.addEventListener("mouseenter", show); col.addEventListener("focus", show); col.addEventListener("click", show);
      bars.append(col);
    });
    bars.addEventListener("mouseleave", () => { tip.hidden = true; bars.querySelectorAll(".wk-col").forEach((c) => c.classList.remove("on")); });
    plot.append(bars, tip);
    const axis = el("div", "wk-axis");
    axis.append(el("span", null, short(weeks[0].week)), el("span", null, short(weeks[Math.floor(weeks.length / 2)].week)), el("span", null, "this week"));
    wrap.append(plot, axis);
    return wrap;
  }

  function statBox(label, value, sub) {
    const b = el("div", "an-stat"); b.append(el("small", null, label), el("strong", null, value)); if (sub) b.append(el("span", null, sub)); return b;
  }

  function render(root) {
    load();
    const sec = el("section", "sec analytics");
    const h = el("div", "sec-h"); h.append(el("h2", null, "Your workbench")); sec.append(h);
    // focus minutes in the last 7 days
    const since = Date.now() - 7 * 864e5;
    const focus = (S.hub.sessions || []).filter((x) => x.start > since).reduce((a, x) => a + (x.end ? Math.round((x.end - x.start) / 60000) : 0), 0);
    const row = el("div", "an-stats");
    row.append(
      statBox("Parts used", stats ? H.fmt(stats.used30) : "–", "last 30 days"),
      statBox("Spent", stats ? H.money(stats.spent30) : "–", "on parts, 30 days"),
      statBox("Built", stats ? String(stats.built) : "–", stats && stats.builtMonth ? stats.builtMonth + " this month" : "projects finished"),
    );
    if (H.enabled("focus")) row.append(statBox("Focus", focus >= 60 ? `${Math.floor(focus / 60)}h ${focus % 60}m` : focus + "m", "last 7 days"));
    sec.append(row);

    const card = el("div", "card an-card");
    if (!stats) card.append(el("p", "muted small", S.online ? "Loading…" : "Charts show when your laptop is reachable."));
    else {
      const head = el("div", "an-head");
      const titles = { used: "Parts used per week", bought: "Parts bought per week", spent: "Spent per week" };
      head.append(el("h3", null, titles[measure]));
      head.append(H.segmented([["used", "Used"], ["bought", "Bought"], ["spent", "Spent"]], measure, (v) => { measure = v; H.render(false); }));
      card.append(head);
      const any = stats.weeks.some((w) => w[measure] > 0);
      if (!any) card.append(el("p", "muted small an-empty", measure === "used" ? "Fills in as you take parts out of stock (the − button, or finishing a build)." : measure === "bought" ? "Fills in when you tick things off the shopping list." : "Fills in when bought parts have a price."));
      card.append(weekChart(stats.weeks, measure, measure === "spent" ? (n) => H.money(n) : (n) => H.fmt(n)));
      if (stats.top.length) {
        card.append(el("h3", "an-sub", "Most used, last 90 days"));
        const ul = el("ul", "an-top"); const top = stats.top[0].used;
        stats.top.forEach((t, i) => {
          const li = el("li"); li.tabIndex = 0;
          const bar = el("i"); bar.style.width = Math.max(4, (t.used / top) * 100) + "%"; bar.style.setProperty("--d", i * 50 + "ms");
          li.append(el("span", null, t.name), el("b", null, H.fmt(t.used) + (t.unit ? " " + t.unit : "")), el("span", "an-track"));
          li.lastChild.append(bar);
          li.addEventListener("click", () => H.Stock.openItem(t.id));
          ul.append(li);
        });
        card.append(ul);
      }
    }
    // time spent per project (focus sessions), last 90 days
    const since90 = Date.now() - 90 * 864e5, per = new Map();
    (S.hub.sessions || []).filter((x) => x.buildId && x.start > since90).forEach((x) => per.set(x.buildId, (per.get(x.buildId) || 0) + Math.max(0, Math.round(((x.end || Date.now()) - x.start) / 60000))));
    const tops = [...per].map(([id, m]) => ({ b: (S.builds.builds || []).find((x) => x.id === id), m })).filter((x) => x.b && x.m > 0).sort((a, b) => b.m - a.m).slice(0, 5);
    if (tops.length) {
      card.append(el("h3", "an-sub", "Time on projects, last 90 days"));
      const ul = el("ul", "an-top"); const max = tops[0].m;
      tops.forEach((t, i) => {
        const li = el("li"); const bar = el("i"); bar.style.width = Math.max(4, (t.m / max) * 100) + "%"; bar.style.setProperty("--d", i * 50 + "ms");
        li.append(el("span", null, t.b.name), el("b", null, t.m >= 60 ? `${Math.floor(t.m / 60)}h ${t.m % 60}m` : t.m + "m"), el("span", "an-track")); li.lastChild.append(bar);
        li.addEventListener("click", () => H.Projects.open(t.b.id)); ul.append(li);
      });
      card.append(ul);
    }
    sec.append(card);
    root.append(sec);
    unlockCard(root, 3);
  }

  // ---------------------------------------------------------------- buy one part, build more
  function unlockList() { return window.StockIdeas.unlocks(window.StockIdeas.match(S.lib.projects, S.lib.types, H.freeItems())); }
  function unlockCard(root, limit = 5) {
    const list = unlockList().slice(0, limit);
    if (!list.length) return null;
    const sec = el("section", "sec unlock");
    const h = el("div", "sec-h"); h.append(el("h2", null, "Buy one part, build more")); sec.append(h);
    sec.append(el("p", "muted small sec-hint", "Each of these is the only part missing for some ideas."));
    const ul = el("ul", "card unlock-list");
    list.forEach((u) => {
      const li = el("li");
      const n = el("span", "unlock-n"); n.append(el("strong", null, "+" + u.ready.length), el("small", null, u.ready.length === 1 ? "idea" : "ideas"));
      const tx = el("span", "r-tx"); const nm = el("strong", null, (u.short > 1 ? u.short + "× " : "") + u.label);
      const pr = window.StockIdeas.priceOf(S.lib.types, u.key); if (pr) nm.append(el("em", "price", " · about " + H.money(pr))); tx.append(nm);
      tx.append(el("small", null, u.ready.slice(0, 2).join(", ") + (u.ready.length > 2 ? ` and ${u.ready.length - 2} more` : "") + (u.closer.length ? ` · ${u.closer.length} more one part closer` : "")));
      const add = H.button("", "icon ghost small", (e) => {
        e.stopPropagation();
        const have = (S.hub.shopping || []).find((x) => !x.done && x.name.toLowerCase() === u.label.toLowerCase());
        if (have) return H.toast("It's already on your shopping list.");
        const x = H.save("shopping", { name: u.label, qty: Math.max(1, u.short), price: pr || 0, created: Date.now() });
        H.undo(`Added ${u.label} to your shopping list`, () => H.del("shopping", x.id));
      }, "cart");
      add.setAttribute("aria-label", "Add " + u.label + " to the shopping list"); add.title = "Add to shopping list";
      li.append(n, tx, add);
      li.addEventListener("click", () => H.Ideas.search(u.label));
      ul.append(li);
    });
    sec.append(ul);
    root.append(sec);
    return sec;
  }

  // ---------------------------------------------------------------- what to buy for a budget
  let budget = 25;
  function recommendCard(root) {
    const I = window.StockIdeas;
    const matched = I.match(S.lib.projects, S.lib.types, H.freeItems());
    const r = I.recommend(matched, S.lib.types, budget);
    if (!r.parts.length && budget === 25 && !I.recommend(matched, S.lib.types, 100).parts.length) return null;
    const sec = el("section", "sec recommend");
    const h = el("div", "sec-h"); h.append(el("h2", null, "Recommended to buy"));
    h.append(H.segmented([[10, H.money(10).replace(/[.,]00/, "")], [25, H.money(25).replace(/[.,]00/, "")], [50, H.money(50).replace(/[.,]00/, "")]], budget, (v) => { budget = v; H.render(false); }));
    sec.append(h);
    const card = el("div", "card rec-card");
    const ready = matched.filter((p) => !p.missing).length;
    const head = el("div", "rec-head");
    const big = el("div", "rec-big"); big.append(el("strong", null, "+" + r.ideas.length), el("small", null, "ideas you could build"));
    const txt = el("p", "muted small"); txt.textContent = r.parts.length ? `For about ${H.money(r.total)} you'd go from ${ready} to ${ready + r.ideas.length} buildable ideas. Prices are typical cheap-shop prices.` : "Nothing fits this budget.";
    head.append(big, txt); card.append(head);
    const ul = el("ul", "rec-list");
    r.parts.forEach((p) => {
      const li = el("li");
      const tx = el("span", "r-tx"); tx.append(el("strong", null, (p.qty > 1 ? p.qty + "× " : "") + p.label), el("small", null, p.ideas.length ? "for " + p.ideas.slice(0, 2).join(", ") + (p.ideas.length > 2 ? ` +${p.ideas.length - 2}` : "") : ""));
      li.append(tx, el("b", "rec-price", (p.known ? "" : "~") + H.money(p.price)));
      li.addEventListener("click", () => H.Ideas.search(p.label));
      ul.append(li);
    });
    card.append(ul);
    if (r.parts.length) {
      const acts = el("div", "rec-acts");
      acts.append(H.button("Add all to shopping list", "primary small", () => {
        const have = new Set((S.hub.shopping || []).filter((x) => !x.done).map((x) => x.name.toLowerCase()));
        const added = r.parts.filter((p) => !have.has(p.label.toLowerCase())).map((p) => H.save("shopping", { name: p.label, qty: p.qty, price: Math.round((p.price / p.qty) * 100) / 100, created: Date.now() }));
        if (!added.length) return H.toast("They're all on your list already.");
        H.undo(`Added ${H.plural(added.length, "part")} to your shopping list`, () => added.forEach((x) => H.del("shopping", x.id)));
      }, "cart"));
      card.append(acts);
    }
    sec.append(card); root.append(sec);
    return sec;
  }

  H.Analytics = { stats: () => stats, render, unlockCard, unlockList, load, recommendCard };
})();
