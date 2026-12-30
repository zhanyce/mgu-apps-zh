"use strict";

function updateUrl(values, clearHash = false) {
  if (location.protocol === "file:") return;
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (clearHash) url.hash = "";
  history.replaceState(history.state, "", url);
}

function picker(guide, unit) {
  const modal = $("#picker");
  const field = $("#find-app");
  const list = $("#picker-items");
  const opener = $("[data-pick]");
  const only = $("#match-only");
  if (!modal.showModal || typeof guideApps === "undefined") return;
  opener.setAttribute("aria-haspopup", "dialog");
  const apps = guideApps.map(app => ({
    ...app, text: normal(app.name + " " + app.terms), title: normal(app.name)
  }));
  function refresh() {
    const words = field.value.trim().split(/\s+/).map(normal).filter(Boolean);
    const matchSystem = app => !unit() || app.systems.includes(unit());
    const matches = apps.filter(app => (!only.checked || matchSystem(app)) &&
      words.every(word => app.text.includes(word)));
    const score = app => Number(matchSystem(app)) * 2 + Number(app.title.startsWith(words[0] || ""));
    matches.sort((a, b) => score(b) - score(a));
    $("#found").textContent = matches.length ? matches.length + " 款应用" : "未找到应用";
    const rows = document.createDocumentFragment();
    if (!matches.length) {
      const tip = document.createElement("p");
      tip.textContent = unit() && only.checked ? "试试其他关键词，或取消车机筛选。" : "请检查应用名或换个关键词。";
      rows.append(tip);
    }
    for (const app of matches) {
      const link = document.createElement("a");
      const base = guide.dataset.base;
      link.href = base + (app.warning ? "/apps/" : "/install/") + app.id + ".html";
      withHmi(link, unit());
      const icon = document.createElement("img");
      icon.alt = "";
      icon.loading = "lazy";
      icon.width = icon.height = 40;
      icon.src = app.icon ? base + "/icons/" + app.id + ".png" : base + "/assets/mark.svg";
      const name = document.createElement("span");
      name.textContent = app.name;
      const label = document.createElement("small");
      label.textContent = app.warning ? "暂缓安装" : app.systems.join(" / ");
      if (!matchSystem(app) || app.warning) label.className = "caution";
      link.append(icon, name, label);
      rows.append(link);
    }
    list.replaceChildren(rows);
    list.scrollTop = 0;
  }
  field.addEventListener("input", refresh);
  only.addEventListener("change", refresh);
  field.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") list.querySelector("a")?.focus();
    if (event.key === "Enter" && !event.isComposing && list.children.length === 1) list.querySelector("a")?.click();
  });
  opener.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    field.value = "";
    only.checked = Boolean(unit());
    only.parentElement.hidden = !unit();
    $("#unit-name").textContent = unit();
    refresh();
    modal.showModal();
  });
  modal.addEventListener("click", event => {
    if (event.target !== modal) return;
    const box = modal.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) modal.close();
  });
}

function wizard(guide) {
  const sections = [...guide.querySelectorAll(".stage")];
  const steps = [...guide.querySelectorAll(".stepper a")];
  const expand = $("#show-all");
  const radios = [...guide.querySelectorAll("input[name=unit]")];
  const selected = new URLSearchParams(location.search).get("hmi");
  const systems = guide.dataset.systems.split(" ").filter(Boolean);
  const match = $("#match");
  const message = $("#match-text");
  const original = message.textContent;
  const alternatives = $("#compatible-apps");
  const unit = () => radios.find(radio => radio.checked).value;
  const unitInput = radios.find(radio => radio.value === selected);
  let showAll = false;
  let mismatch = false;
  if (unitInput) unitInput.checked = true;
  $("#system-choice").hidden = false;

  function displayStep(focus = false) {
    const anchor = document.getElementById(location.hash.slice(1));
    const current = mismatch ? sections[0] : anchor?.closest(".stage") || sections[0];
    const index = sections.indexOf(current);
    expand.hidden = mismatch;
    expand.setAttribute("aria-pressed", String(showAll));
    expand.textContent = showAll ? "分步查看" : "展开全部步骤";
    for (const [i, step] of steps.entries()) {
      const disabled = mismatch && i > 0;
      if (disabled) {
        step.setAttribute("aria-disabled", "true");
        step.removeAttribute("href");
      } else {
        step.removeAttribute("aria-disabled");
        step.setAttribute("href", "#" + sections[i].id);
      }
      if (i === index) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
      sections[i].hidden = disabled || (!showAll && i !== index);
    }
    if (!mismatch && anchor?.tagName === "DETAILS") anchor.open = true;
    if (focus) {
      const target = !mismatch && anchor?.tagName === "DETAILS" ? anchor : current;
      target.querySelector("h2,summary")?.focus({preventScroll: true});
      if (target !== current || showAll) target.scrollIntoView({block: "start"});
      else if ($(".guide-tools").getBoundingClientRect().top < 0 || current.getBoundingClientRect().top > innerHeight / 2) {
        $(".guide-tools").scrollIntoView({block: "start"});
      }
    }
  }

  function checkSystem() {
    const hmi = unit();
    mismatch = Boolean(hmi && systems.length && !systems.includes(hmi));
    match.classList.toggle("mismatch", mismatch);
    match.classList.toggle("matched", Boolean(hmi && systems.length && !mismatch));
    alternatives.hidden = !hmi || (systems.length > 0 && !mismatch);
    alternatives.textContent = "查看 " + hmi + " 应用";
    withHmi(alternatives, hmi);
    $("#continue").hidden = mismatch;
    if (mismatch) {
      message.textContent = "此版本仅标注 " + systems.join(" / ") + "，未标注支持 " + hmi + "。请核对系统或更换应用，暂不继续安装。";
    } else if (hmi && systems.length) {
      message.textContent = "发布清单包含 " + hmi + "。安装前还需核对车型、硬件和固件。";
    } else if (hmi) {
      message.textContent = "已选择 " + hmi + "。可以先添加应用源，或选择应用查看具体要求。";
    } else {
      message.textContent = original;
    }
    systemLinks(hmi);
    if (mismatch) showAll = false;
    displayStep();
  }

  radios.forEach(radio => radio.addEventListener("change", () => {
    checkSystem();
    updateUrl({hmi: unit()}, mismatch);
  }));
  expand.addEventListener("click", () => {
    showAll = !showAll;
    displayStep();
  });
  window.addEventListener("hashchange", () => displayStep(true));
  checkSystem();
  if (mismatch) updateUrl({}, true);
  if (location.hash === "#cockpit") displayStep(true);
  picker(guide, unit);
}

function directory(root) {
  const query = $("#lookup");
  const groups = [...root.querySelectorAll("[data-group]")];
  const rows = [...root.querySelectorAll(".lookup")].map(item => ({
    item, text: normal(item.dataset.terms || item.textContent + " " + (item.dataset.keywords || ""))
  }));
  const params = new URLSearchParams(location.search);
  const empty = $(".no-match");
  let group = groups.find(btn => btn.dataset.group === params.get("group"))?.dataset.group || "";
  const inGroup = item => !group || item.dataset.filter.split(" ").includes(group);
  query.value = params.get("q") || "";

  function filter(save = true) {
    // 支持整行粘贴商店的常见错误，忽略具体版本号等可变内容。
    let term = query.value.trim();
    const needs = term.match(/\bneeds\s+([a-z0-9_-]+)\s+v?\d+\.\d+\.\d+/i);
    if (document.body.classList.contains("components")) {
      if (needs) term = needs[1];
    } else if (needs) term = "提示缺少运行组件";
    else if (/ECONNRESET/i.test(term)) term = "ECONNRESET";
    else if (/(?:^|\D)64\s*m(?:i?b)?(?![a-z0-9])/i.test(term)) term = "64 MB";
    else if (/needs a renderer/i.test(term)) term = "needs a renderer";
    else if (/not for this head unit/i.test(term)) term = "not for this head unit";
    else if (/github limit reached/i.test(term)) term = "github limit reached";
    const words = term.split(/\s+/).map(normal).filter(Boolean);
    let count = 0;
    for (const {item, text} of rows) {
      item.hidden = !inGroup(item) || !words.every(word => text.includes(word));
      if (!item.hidden) count++;
    }
    for (const btn of groups) btn.setAttribute("aria-pressed", String(group === btn.dataset.group));
    empty.hidden = count > 0;
    $("#result-count").textContent = count + " 条";
    if (save) updateUrl({q: term, group}, true);
    return term;
  }

  function reveal() {
    const target = document.getElementById(location.hash.slice(1));
    if (!target?.matches(".lookup")) return;
    if (target.hidden) {
      if (!inGroup(target)) group = "";
      let term = filter(false);
      if (target.hidden) {
        query.value = "";
        term = filter(false);
      }
      updateUrl({q: term, group});
    }
    target.open = true;
    target.scrollIntoView({block: "start"});
  }

  for (const {item} of rows) {
    const button = document.createElement("button");
    button.className = "text-link permalink";
    button.type = "button";
    button.textContent = "复制此" + root.dataset.directory + "链接";
    button.addEventListener("click", () => {
      const url = new URL(location.href);
      url.search = "";
      url.hash = item.id;
      copy(url.href);
    });
    item.querySelector(".answer").append(button);
  }
  groups.forEach(btn => btn.addEventListener("click", () => {
    group = btn.dataset.group;
    filter();
  }));
  query.addEventListener("input", () => filter());
  $("[data-reset]").addEventListener("click", () => {
    query.value = group = "";
    filter();
    query.focus();
  });
  root.addEventListener("click", event => {
    const link = event.target.closest("a[href^='#']");
    if (link && link.hash === location.hash) reveal();
  });
  window.addEventListener("hashchange", reveal);
  enableSearchShortcuts(query, $(".filter-row"));
  filter(false);
  reveal();
}

if ($(".guide")) wizard($(".guide"));
if ($(".directory")) directory($(".directory"));
