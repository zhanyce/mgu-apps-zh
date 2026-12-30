"use strict";

function updates() {
  const params = new URLSearchParams(location.search);
  const search = $("#lookup");
  const saved = $("#saved-only");
  const periods = [...document.querySelectorAll("[data-period]")];
  const kinds = [...document.querySelectorAll("button[data-kind]")];
  const empty = $(".no-match");
  const reminders = $(".reminders");
  if (reminders && matchMedia("(max-width: 830px)").matches) reminders.open = false;
  const days = [...document.querySelectorAll(".update-day")].map(node => ({
    node,
    date: node.dataset.date,
    toggle: node.querySelector(".day-more"),
    rows: [...node.querySelectorAll(".change-row")].map(item => ({
      item, ...item.dataset, terms: normal(item.dataset.terms + item.textContent),
      versions: item.querySelector(".change-version").textContent.split(" → "),
    })),
  }));
  const limit = 12;
  const expanded = new Set(history.state?.expanded);
  const unseen = days.reduce((sum, day) => sum + day.rows.filter(row => row.stamp > library.since).length, 0);
  if (unseen) $("#unseen").textContent = String(unseen);

  let onlySaved = params.get("saved") === "1";
  const fallback = onlySaved || library.latest < recentStart(7) ? "all" : "7";
  let period = periods.find(b => b.dataset.period === params.get("period"))?.dataset.period || fallback;
  let kind = kinds.find(b => b.dataset.kind === params.get("kind"))?.dataset.kind || "";
  search.value = params.get("q") || "";

  function update() {
    // 完整的版本号只匹配变更前后的版本，避免 0.1.4 命中 0.1.4107。
    const words = [], versions = [];
    for (const part of search.value.normalize("NFKC").trim().split(/\s+/)) {
      const version = /^v?(\d+\.\d+\.\d+)$/i.exec(part);
      if (version) versions.push(version[1]);
      else if (normal(part)) words.push(normal(part));
    }
    const counts = new Map(kinds.map(b => [b.dataset.kind, 0]));
    const from = ["7", "30"].includes(period) ? recentStart(Number(period)) : 0;
    for (const day of days) {
      let matched = 0;
      const open = expanded.has(day.date);
      for (const row of day.rows) {
        const include = +row.stamp >= from && (period !== "since" || row.stamp > library.since)
          && (!onlySaved || (row.kind !== "tool" && library.has(row.key)))
          && versions.every(version => row.versions.includes(version))
          && words.every(word => row.terms.includes(word));
        if (include) {
          counts.set("", counts.get("") + 1);
          counts.set(row.kind, counts.get(row.kind) + 1);
        }
        const match = include && (!kind || kind === row.kind);
        if (match) matched++;
        row.item.hidden = !match || (!open && matched > limit);
      }
      day.node.hidden = !matched;
      day.toggle.hidden = matched <= limit;
      day.toggle.firstChild.textContent = open ? "收起当天更新 " : "展开其余 " + (matched - limit) + " 条更新 ";
      day.toggle.setAttribute("aria-expanded", String(open));
    }
    for (const button of periods) {
      button.setAttribute("aria-pressed", String(period === button.dataset.period));
    }
    for (const button of kinds) {
      button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
      button.querySelector("span").textContent = String(counts.get(button.dataset.kind));
      button.disabled = onlySaved && button.dataset.kind === "tool";
    }
    saved.setAttribute("aria-pressed", String(onlySaved));
    const hint = $("#since-hint");
    hint.hidden = period !== "since" || !counts.get(kind);
    hint.textContent = "这里列出上次访问后发布的变化。再次打开更新中心时，将从本次记录继续。";
    $("#result-count").textContent = "共 " + counts.get(kind) + " 条更新";
    empty.hidden = counts.get(kind) > 0;
    if (!empty.hidden) {
      const noneSaved = onlySaved && !library.size;
      const noNew = period === "since" && !unseen;
      const savedUnavailable = !library.available && (noneSaved || noNew);
      empty.querySelector("h2").textContent = savedUnavailable ? "浏览器无法保存记录"
        : noneSaved ? "还没有收藏应用" : noNew ? "上次访问后暂无更新" : "没有匹配的更新";
      empty.querySelector("p").textContent = savedUnavailable ? "允许本站使用本地存储后再试。仍可按日期和类型查看更新。"
        : noneSaved ? "在应用旁点亮星标，收藏的应用有更新时就能在这里看到。"
        : noNew ? "已记录当前发布进度，下次来这里可以直接查看新变化。"
        : "试试扩大时间范围、修改关键词或取消筛选。";
      empty.querySelector("a").hidden = !noneSaved || savedUnavailable;
    }

    if (location.protocol !== "file:") {
      const url = new URL(location.href);
      const filters = {period, kind, saved: onlySaved ? "1" : "", q: search.value.trim()};
      for (const [key, value] of Object.entries(filters)) {
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      }
      history.replaceState({release: library.latest, since: library.since, expanded: [...expanded]}, "", url);
    }
  }

  function filter() {
    expanded.clear();
    update();
  }
  for (const button of periods) button.addEventListener("click", () => {
    period = button.dataset.period;
    filter();
  });
  for (const button of kinds) button.addEventListener("click", () => {
    kind = button.dataset.kind;
    filter();
  });
  for (const day of days) day.toggle.addEventListener("click", () => {
    const opening = !expanded.delete(day.date);
    if (opening) expanded.add(day.date);
    update();
    if (opening) {
      day.rows.filter(row => !row.item.hidden)[limit].item.querySelector("a").focus({preventScroll: true});
    } else {
      day.node.scrollIntoView({block: "start"});
    }
  });
  saved.addEventListener("click", () => {
    onlySaved = !onlySaved;
    if (onlySaved && kind === "tool") kind = "";
    filter();
  });
  if (onlySaved && kind === "tool") kind = "";
  search.addEventListener("input", filter);
  $("[data-reset]").addEventListener("click", () => {
    search.value = kind = "";
    period = "all";
    onlySaved = false;
    filter();
    periods.find(b => b.dataset.period === period).focus();
  });
  document.addEventListener("favoriteschange", event => {
    if (!onlySaved) return;
    update();
    if (event.detail && !event.detail.getClientRects().length) saved.focus({preventScroll: true});
  });
  enableSearchShortcuts(search, $(".kinds"));
  $(".update-controls").hidden = $(".kinds").hidden = false;
  update();
}

updates();
