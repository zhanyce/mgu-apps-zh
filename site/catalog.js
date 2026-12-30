"use strict";

const $ = (selector) => document.querySelector(selector);
const toast = $("#toast");
const dialog = $("#quick");
const menu = $(".menu");
let toastTimer;

function announce(message) {
  clearTimeout(toastTimer);
  (dialog.open ? dialog : document.body).append(toast);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ""; }, 2400);
}

async function copy(text, element) {
  try {
    await navigator.clipboard.writeText(text);
    announce("已复制到剪贴板");
  } catch {
    if (element) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      announce("已选中内容，请手动复制");
    } else {
      window.prompt("复制链接", text);
    }
  }
}

document.querySelectorAll("[data-copy]").forEach(button => {
  const code = button.previousElementSibling;
  button.addEventListener("click", () => copy(code.textContent, code));
});
$("#share")?.addEventListener("click", () => copy(location.href));

function toggleMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  $("#navigation").classList.toggle("open", open);
}

menu.addEventListener("click", event => {
  const open = menu.getAttribute("aria-expanded") !== "true";
  toggleMenu(open);
  if (open && event.detail === 0) $("#navigation a").focus();
});
document.addEventListener("click", event => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
$(".topbar").addEventListener("focusout", event => {
  if (!event.currentTarget.contains(event.relatedTarget)) toggleMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    toggleMenu(false);
    menu.focus();
  }
});

$("[data-quick]").addEventListener("click", event => {
  if (dialog.showModal && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
    event.preventDefault();
    dialog.showModal();
  }
});
dialog.addEventListener("click", event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) dialog.close();
});
dialog.addEventListener("close", () => { toast.textContent = ""; });

function compareVersion(box) {
  const field = box.querySelector("input");
  const status = box.querySelector("[role=status]");
  const {minimum, current, alternative, origin} = box.dataset;
  function compare(left, right) {
    const a = left.split(".").map(BigInt);
    const b = right.split(".").map(BigInt);
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
    }
    return 0;
  }
  function check() {
    const value = field.value.trim().replace(/^v/i, "");
    let message = "";
    let ok = false;
    if (field.value.trim()) {
      if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value)) {
        message = "请输入三段版本号，例如 " + minimum;
      } else if (value === alternative) {
        message = "版本号与另一个来源的同名组件一致。请先核对「" + origin + "」。";
      } else if (compare(value, minimum) < 0) {
        message = "低于 " + minimum + "，请检查更新。";
      } else if (compare(value, current) > 0) {
        message = "高于源内版本，请核对组件来源，先不要降级。";
      } else {
        ok = true;
        message = "已达到最低版本要求。";
      }
    }
    status.classList.toggle("meets", ok);
    status.textContent = message;
  }
  field.addEventListener("input", check);
  check();
  box.hidden = false;
}

document.querySelectorAll(".check-version").forEach(compareVersion);
document.querySelectorAll("[data-version-tip]").forEach(tip => { tip.hidden = false; });

const back = $("[data-back]");
if (back && document.referrer) {
  const previous = new URL(document.referrer);
  const home = new URL(back.href);
  const updates = new URL("updates.html", home);
  if (previous.origin === location.origin &&
      [home.pathname, new URL(".", home).pathname, updates.pathname].includes(previous.pathname)) {
    if (previous.pathname === updates.pathname) back.lastChild.textContent = " 返回更新中心";
    else if (previous.searchParams.get("saved") === "1") back.lastChild.textContent = " 返回我的收藏";
    back.href = previous.href;
    back.addEventListener("click", event => {
      if (history.length > 1 && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        event.preventDefault();
        history.back();
      }
    });
  }
}

function normal(text) {
  return text.normalize("NFKC").toLowerCase().replaceAll("档", "挡")
    .replace(/[^\p{Letter}\p{Number}+]/gu, "");
}

function withHmi(link, hmi) {
  const url = new URL(link.href);
  if (hmi) url.searchParams.set("hmi", hmi);
  else url.searchParams.delete("hmi");
  link.href = url.href;
}

function systemLinks(hmi) {
  for (const link of document.querySelectorAll("[data-hmi-link], .navigation a[href*='guide.html'], a[href*='install/']")) {
    withHmi(link, hmi);
  }
}

const detail = $(".detail");
if (detail) {
  function showVersion() {
    document.getElementById(location.hash.slice(1))?.closest(".past-versions")?.setAttribute("open", "");
  }
  showVersion();
  window.addEventListener("hashchange", showVersion);
  const unit = new URLSearchParams(location.search).get("hmi");
  if (["ID7", "ID8"].includes(unit)) {
    systemLinks(unit);
    if (!detail.dataset.systems.split(" ").includes(unit)) {
      const notice = document.createElement("section");
      notice.className = "warning";
      const title = document.createElement("h2");
      title.textContent = "此版本未标注支持 " + unit;
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = "../index.html?hmi=" + unit + "#catalog";
      link.textContent = "查看 " + unit + " 应用";
      notice.append(title, link);
      $(".app-title").after(notice);
      if ($(".install .primary")) $(".install").hidden = true;
    }
  }
}

function picks(params) {
  const tabs = [...document.querySelectorAll("[data-pick]")];
  const more = $(".pick-head a");
  $("#highlights").className = "sr-only";
  $(".pick-tabs").hidden = false;
  for (const tab of tabs) {
    const panel = $("#pick-" + tab.dataset.pick);
    tab.hidden = !panel.childElementCount;
    tab.setAttribute("aria-controls", panel.id);
    const select = () => {
      for (const other of tabs) {
        other.setAttribute("aria-pressed", String(other === tab));
        $("#pick-" + other.dataset.pick).hidden = other !== tab;
      }
      $("#highlights").textContent = tab.textContent;
      more.href = "updates.html" + (tab.dataset.pick === "featured" ? "" : "?period=all&kind=" + tab.dataset.pick);
      if (location.protocol !== "file:") {
        const url = new URL(location.href);
        if (tab.dataset.pick === "featured") url.searchParams.delete("pick");
        else url.searchParams.set("pick", tab.dataset.pick);
        history.replaceState(history.state, "", url);
      }
    };
    tab.addEventListener("click", select);
    if (!tab.hidden && tab.dataset.pick === params.get("pick")) select();
  }
}

function catalog() {
  const search = $("#query");
  const hmi = $("#hmi");
  const status = $("#status");
  const sort = $("#sort");
  const more = $("#more");
  const clear = $("#clear");
  const list = $("#apps");
  const tabs = [...document.querySelectorAll(".categories button")];
  const pageSize = 18;
  const params = new URLSearchParams(location.search);
  picks(params);
  const onlySaved = params.get("saved") === "1";
  $(".saved-bar").hidden = !onlySaved;
  if (onlySaved) {
    document.body.classList.add("saved");
    $("#home-title").textContent = "我的收藏";
    $(".hero p").textContent = library.available ? "收藏仅保存在当前浏览器。点击星标可取消收藏。" : "浏览器未允许保存，收藏仅在当前页面有效。";
    search.placeholder = "搜索收藏的应用";
    $(".saved-link").setAttribute("aria-current", "page");
    $(".navigation a[aria-current]")?.removeAttribute("aria-current");
    document.title = "我的收藏 · MGU Apps";
  }
  const cards = [...list.children].map((node, order) => ({
    node, order,
    name: normal(node.querySelector("h3").textContent),
    keywords: node.dataset.terms.split("|").flatMap(field => [normal(field), ...field.split(" ").map(normal)]),
    description: normal(node.querySelector("p").textContent + node.dataset.category),
    model: node.dataset.hmi.split(" "),
    issue: Boolean(node.querySelector(".caution")),
  }));
  const collator = new Intl.Collator("zh-CN", {numeric: true, sensitivity: "base"});
  let category = tabs.find(t => t.dataset.category === params.get("category"))?.dataset.category || "";
  let limit = history.state?.limit || pageSize;

  search.value = params.get("q") || "";
  for (const select of [hmi, status, sort]) {
    const value = params.get(select.id);
    if ([...select.options].some(o => o.value === value)) select.value = value;
  }

  function rank(card, word) {
    if (card.name === word) return 12;
    if (/^id[78]$/.test(word)) return card.model.includes(word.toUpperCase()) ? 10 : 0;
    if (card.name.startsWith(word)) return 9;
    if (card.keywords.includes(word)) return 8;
    if (card.name.includes(word)) return 7;
    if (card.keywords.some(k => k.includes(word))) return 5;
    if (card.description.includes(word)) return 3;
    if (word === "hud" && (card.name + card.description).includes("抬头显示")) return 2;
    if (word === "抬头显示" && (card.name + card.description).includes("hud")) return 2;
    return 0;
  }

  function update(reset = true) {
    if (reset) limit = pageSize;
    const query = search.value.trim();
    const words = query.split(/\s+/).map(normal).filter(Boolean);
    const matches = [];
    const start = recentStart(status.value === "new" ? 30 : 7);
    for (const card of cards) {
      if (onlySaved && !library.has(card.node.dataset.key)) continue;
      if (status.value === "issue" && !card.issue) continue;
      if (["updated", "new"].includes(status.value) && card.node.dataset[status.value] < start) continue;
      if (category && category !== card.node.dataset.category) continue;
      if (hmi.value && !card.model.includes(hmi.value)) continue;
      const ranks = words.map(word => rank(card, word));
      if (ranks.includes(0) || (query && !words.length)) continue;
      card.score = ranks.reduce((a, b) => a + b, 0);
      matches.push(card);
    }
    matches.sort((a, b) => {
      if (sort.value === "name") return collator.compare(a.name, b.name);
      if (sort.value) return b.node.dataset[sort.value] - a.node.dataset[sort.value] || b.score - a.score;
      return b.score - a.score || a.order - b.order;
    });
    const visible = matches.slice(0, limit).map(card => card.node);
    for (const node of visible) withHmi(node.querySelector(".card"), hmi.value);
    for (const link of document.querySelectorAll(".feature, .recent")) withHmi(link, hmi.value);
    systemLinks(hmi.value);
    list.replaceChildren(...visible);
    more.hidden = matches.length <= limit;
    $("#empty").hidden = matches.length !== 0;
    $("#total").textContent = matches.length + " 款";
    const title = status.value ? status.selectedOptions[0].textContent : (category || "全部") + "应用";
    $("#catalog-title").textContent = query ? "搜索结果" : onlySaved ? "收藏列表" : title;
    if (onlySaved) {
      const none = !cards.some(card => library.has(card.node.dataset.key));
      $("#empty h3").textContent = !library.available ? "浏览器无法保存收藏" : none ? "还没有收藏应用" : "收藏中没有匹配的应用";
      $("#empty p").textContent = !library.available ? "请允许本站使用本地存储后再试。"
        : none ? "在应用卡片或详情页点亮星标，就可以在这里找到它。" : "试试其他关键词，或清空筛选条件。";
      $("#reset").textContent = none ? "浏览全部应用" : "清空筛选";
    }
    $(".featured").hidden = onlySaved || Boolean(query || status.value) || hmi.value === "ID8";
    $(".hero").classList.toggle("searching", Boolean(query));
    clear.hidden = !search.value;
    $(".search kbd").hidden = !clear.hidden;
    for (const tab of tabs) {
      tab.setAttribute("aria-pressed", String(tab.dataset.category === category));
    }

    // 只把筛选条件写入链接，返回目录时从历史记录恢复展开的数量。
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({q: query, category, hmi: hmi.value, sort: sort.value, status: status.value})) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (reset) url.hash = "";
    if (location.protocol !== "file:") history.replaceState({limit}, "", url);
  }

  tabs.forEach(tab => tab.addEventListener("click", () => {
    category = tab.dataset.category;
    update();
  }));
  search.addEventListener("input", () => update());
  $(".search").addEventListener("submit", event => {
    event.preventDefault();
    search.blur();
    $("#catalog").scrollIntoView({block: "start"});
  });
  for (const select of [hmi, status, sort]) select.addEventListener("change", () => update());
  clear.addEventListener("click", () => {
    search.value = "";
    update();
    search.focus();
  });
  $("#reset").addEventListener("click", () => {
    if (onlySaved && !cards.some(card => library.has(card.node.dataset.key))) {
      location.href = $("[data-show-all]").href;
      return;
    }
    search.value = category = hmi.value = status.value = sort.value = "";
    update();
    tabs[0].focus();
  });
  more.addEventListener("click", () => {
    const next = limit;
    limit += pageSize;
    update(false);
    list.children[next]?.querySelector(".card").focus({preventScroll: true});
  });
  if (onlySaved) document.addEventListener("favoriteschange", event => {
    const index = [...list.children].indexOf(event.detail?.closest(".app-tile"));
    update(false);
    if (index >= 0) {
      (list.children[Math.min(index, list.childElementCount - 1)]?.querySelector(".favorite") || $("#reset"))
        .focus({preventScroll: true});
    }
  });
  enableSearchShortcuts(search, $(".categories"));
  update(false);
}

function enableSearchShortcuts(search, filters) {
  const jump = $("#jump-search");
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      jump.hidden = entry.boundingClientRect.bottom > 0;
    }).observe(filters);
    jump.addEventListener("click", () => search.focus());
  }
  document.addEventListener("keydown", event => {
    if (dialog.open || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "/" && !event.target.matches("input,select,textarea")) {
      event.preventDefault();
      search.focus();
    }
  });
}

if ($("#apps")) catalog();
