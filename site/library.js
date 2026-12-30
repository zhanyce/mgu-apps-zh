"use strict";

// 按北京时间计算第一个自然日的起点，包含今天。返回值与发布记录一样用秒表示。
function recentStart(days) {
  const offset = 8 * 3600;
  const today = Math.floor((Date.now() / 1000 + offset) / 86400);
  return (today - days + 1) * 86400 - offset;
}

// 收藏只保存应用 ID。浏览器禁用存储时，当前页面仍可临时标记。
const library = (() => {
  const savedKey = "mgu-apps-zh.favorites.v1";
  const viewedKey = "mgu-apps-zh.lastRelease.v1";
  const buttons = [...document.querySelectorAll("[data-save]")];
  let available = true;

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      available = false;
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      available = false;
    }
  }

  function savedApps() {
    try {
      const ids = JSON.parse(read(savedKey));
      if (Array.isArray(ids)) {
        return new Set(ids.filter(id => typeof id === "string" && /^[a-z0-9_-]+$/.test(id)));
      }
    } catch {
      // 只忽略损坏的收藏，不改写浏览器中的其他记录。
    }
    return new Set();
  }

  let saved = savedApps();
  const link = document.querySelector(".saved-link");
  link.hidden = false;
  function refresh() {
    for (const button of buttons) {
      const active = saved.has(button.dataset.save);
      button.hidden = false;
      button.setAttribute("aria-pressed", String(active));
      button.title = active ? "取消收藏" : "收藏应用";
      const text = button.querySelector("span");
      if (text) text.textContent = active ? "已收藏" : "收藏";
    }
    link.title = "我的收藏（" + saved.size + "）";
  }

  function sync() {
    if (!available) return;
    saved = savedApps();
    refresh();
    document.dispatchEvent(new Event("favoriteschange"));
  }
  refresh();
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-save]");
    if (!button) return;
    if (available) saved = savedApps();
    const id = button.dataset.save;
    const adding = !saved.delete(id);
    if (adding) saved.add(id);
    write(savedKey, JSON.stringify([...saved]));
    refresh();
    document.dispatchEvent(new CustomEvent("favoriteschange", {detail: button}));
    announce(available ? (adding ? "已加入我的收藏" : "已取消收藏") : "浏览器未允许保存，收藏仅在当前页面有效");
  });
  window.addEventListener("storage", event => {
    if (!event.key || event.key === savedKey) sync();
    if (!event.key || event.key === viewedKey) markUpdates();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      sync();
      markUpdates();
    }
  });

  // 首页首次打开时建立起点，以后仅进入更新中心才移动起点。
  // 返回或刷新同一条历史记录时，仍按进入该页之前的位置筛选。
  const latest = Number(document.querySelector("[data-published]")?.dataset.published);
  function lastRelease() {
    const value = Number(read(viewedKey));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  }
  function markUpdates() {
    const last = lastRelease();
    const pending = last > 0 && latest > last;
    for (const item of document.querySelectorAll("[data-updates]")) {
      item.classList.toggle("pending", pending);
      item.setAttribute("aria-label", pending ? "更新中心，有新动态" : "更新中心");
    }
  }
  const last = lastRelease();
  const since = history.state?.release === latest ? history.state.since : last || latest;
  if (latest && (!last || (document.querySelector(".updates-page") && latest > last))) {
    write(viewedKey, String(latest));
  }
  markUpdates();
  return {
    has: key => saved.has(key),
    get size() { return saved.size; },
    get available() { return available; },
    since, latest,
  };
})();
