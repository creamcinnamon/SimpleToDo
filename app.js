"use strict";

const storageKey = `simple-todo:v1:${new URL("./", location.href).pathname}`;
const weekday = ["일", "월", "화", "수", "목", "금", "토"];
const defaultThemeColor = "#4438ad";
const emptyData = { days: {}, months: {}, note: "", fontSize: 10, themeColor: defaultThemeColor };
const byId = (id) => document.getElementById(id);
const dialog = byId("editor");
const form = byId("editor-form");
const schedule = byId("planner");
const history = byId("history");
const expanded = new Set();
let data = emptyData;
let selection;
let editorTrigger;
let tab = "planner";
let calendar;
let storageUnreadable = false;
let statusTimer;

const iconPaths = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h3m4 0h3"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9m-9 4h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 2-.7 2.8-2 .9L4.7 5l-2 3.5 2 2v3l-2 2 2 3.5 2.6-.7 2 .9L10 22h4l.7-2.8 2-.9 2.6.7 2-3.5-2-2v-3l2-2-2-3.5-2.6.7-2-.9L14 2z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2"/>',
  note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zm0 0v6h6M8 13h8m-8 4h5"/>',
  edit: '<path d="m15.5 5.5 3 3M5 19l1-4 10-10a2.1 2.1 0 0 1 3 3L9 18z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};

function icon(name) {
  const wrapper = document.createElement("span");
  wrapper.dataset.icon = name;
  drawIcon(wrapper);
  return wrapper;
}

function drawIcon(wrapper) {
  wrapper.setAttribute("aria-hidden", "true");
  wrapper.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">${iconPaths[wrapper.dataset.icon] || ""}</svg>`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, label, action) {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function pad(number) {
  return String(number).padStart(2, "0");
}

function dayKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function monthLabel(key, full = false) {
  const [year, month] = key.split("-");
  return `${full ? year + "년 " : ""}${Number(month)}월`;
}

function dayLabel(key) {
  return key.slice(5).replace("-", ".");
}

function fullDayLabel(key) {
  return `${monthLabel(key, true)} ${Number(key.slice(8))}일`;
}

function getCalendar(today) {
  const year = today.getFullYear();
  const month = today.getMonth();
  const yesterday = new Date(year, month, today.getDate() - 1, 12);
  const end = new Date(year, month + 2, 1, 12);
  const groups = new Map();

  for (const date = new Date(yesterday); date < end; date.setDate(date.getDate() + 1)) {
    const key = dayKey(date);
    const monthID = key.slice(0, 7);
    if (!groups.has(monthID)) groups.set(monthID, []);
    groups.get(monthID).push({ key, weekday: date.getDay() });
  }

  const future = [];
  for (let offset = 2; offset < 12; offset++) {
    future.push(dayKey(new Date(year, month + offset, 1, 12)).slice(0, 7));
  }

  return { today, todayKey: dayKey(today), cutoff: dayKey(yesterday), groups, future };
}

function plans(bucket, key) {
  return data[bucket][key] || [];
}

function notify(message) {
  const status = byId("status");
  clearTimeout(statusTimer);
  status.textContent = message;
  status.hidden = false;
  statusTimer = setTimeout(() => { status.hidden = true; }, 4300);
}

function readData() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return emptyData;
    const saved = JSON.parse(raw);
    if (!saved || !saved.days || !saved.months || typeof saved.note !== "string") throw new Error();
    const fontSize = Number.isInteger(saved.fontSize) && saved.fontSize >= 10 && saved.fontSize <= 24 ? saved.fontSize : 10;
    const themeColor = /^#[0-9a-f]{6}$/i.test(saved.themeColor) ? saved.themeColor : defaultThemeColor;
    return { ...saved, fontSize, themeColor };
  } catch {
    storageUnreadable = true;
    notify("저장된 일정을 열 수 없어요. 브라우저 저장 공간을 확인해 주세요.");
    return emptyData;
  }
}

function commit(next) {
  try {
    if (storageUnreadable) throw new Error();
    localStorage.setItem(storageKey, JSON.stringify(next));
    data = next;
    return true;
  } catch {
    const message = "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.";
    if (dialog.open) {
      byId("form-error").textContent = message;
      byId("form-error").hidden = false;
    } else {
      notify(message);
    }
    return false;
  }
}

function updateItemButton(node, item) {
  node.setAttribute("aria-pressed", String(item.done));
  node.textContent = item.title;
}

function planRow(bucket, key, suffix) {
  const monthly = bucket === "months";
  const today = key === calendar.todayKey;
  const row = el("div", `plan-row ${monthly ? "month-row" : ""} ${today ? "today-row" : ""}`);
  row.id = `row-${key}`;
  const title = monthly ? monthLabel(key, true) : fullDayLabel(key);
  const edit = (event) => openEditor({ kind: "plans", bucket, key, title }, event.currentTarget);
  const date = button("date-button", monthly ? monthLabel(key) : dayLabel(key), edit);
  date.setAttribute("aria-label", `${title}${today ? ", 오늘" : ""} 일정 편집`);
  if (today) date.setAttribute("aria-current", "date");
  if (suffix) date.append(el("small", "", suffix));

  const items = el("div", "items");
  for (const [index, item] of plans(bucket, key).entries()) {
    const task = button("item", "", (event) => {
      const list = plans(bucket, key);
      if (!list[index]) return;
      const nextItem = { ...list[index], done: !list[index].done };
      const nextList = list.map((entry, position) => position === index ? nextItem : entry);
      if (commit({ ...data, [bucket]: { ...data[bucket], [key]: nextList } })) {
        updateItemButton(event.currentTarget, nextItem);
      }
    });
    updateItemButton(task, item);
    items.append(task);
  }

  const add = button("add-button", "", edit);
  add.setAttribute("aria-label", `${title} 일정 추가 또는 수정`);
  add.append(icon("plus"));
  row.append(date, items, add);
  return row;
}

function renderPlanner() {
  const daily = document.createDocumentFragment();
  for (const [key, days] of calendar.groups) {
    if (days[0].key.endsWith("-01-01")) daily.append(el("p", "year-marker", key.slice(0, 4) + "년"));
    const card = el("section", "month-card");
    card.setAttribute("aria-label", monthLabel(key, true));
    card.append(planRow("months", key, ""));
    for (const day of days) {
      if (day.weekday === 1) {
        const divider = el("div", "week-marker", "-");
        divider.setAttribute("aria-hidden", "true");
        card.append(divider);
      }
      card.append(planRow("days", day.key, weekday[day.weekday]));
    }
    daily.append(card);
  }
  byId("daily").replaceChildren(daily);

  const months = document.createDocumentFragment();
  let card = el("div", "month-card");
  for (const [index, key] of calendar.future.entries()) {
    if (index === 0 || key.endsWith("-01")) {
      if (index) months.append(card);
      months.append(el("p", "year-marker", key.slice(0, 4) + "년"));
      card = el("div", "month-card");
    }
    card.append(planRow("months", key, ""));
  }
  months.append(card);
  byId("monthly").replaceChildren(months);

  byId("note-preview").textContent = data.note || "메모 추가";
  byId("edit-note").classList.toggle("has-note", Boolean(data.note));
}

function renderHistory() {
  const olderDays = Object.keys(data.days).filter((key) => key < calendar.cutoff).sort().reverse();
  const olderMonths = Object.keys(data.months).filter((key) => key < calendar.cutoff.slice(0, 7));
  const groups = new Map(olderMonths.map((key) => [key, []]));
  for (const key of olderDays) {
    const month = key.slice(0, 7);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month).push(key);
  }
  const result = document.createDocumentFragment();
  if (!groups.size) {
    const empty = el("div", "empty-state");
    empty.append(icon("archive"), el("h2", "", "지난 일정이 없어요"), el("p", "", "그저께까지의 일정이 이곳에 월별로 모여요."));
    result.append(empty);
  }
  for (const key of [...groups.keys()].sort().reverse()) {
    const card = el("details", "history-card");
    card.open = expanded.has(key);
    card.addEventListener("toggle", () => {
      if (!card.isConnected) return;
      if (card.open) expanded.add(key);
      else expanded.delete(key);
    });
    card.append(el("summary", "", monthLabel(key, true)));
    if (olderMonths.includes(key)) card.append(planRow("months", key, ""));
    for (const day of groups.get(key)) card.append(planRow("days", day, ""));
    result.append(card);
  }
  history.replaceChildren(result);
}

function render() {
  const current = calendar.today;
  byId("banner-date").textContent = `${current.getFullYear()}년 ${current.getMonth() + 1}월 ${current.getDate()}일 ${weekday[current.getDay()]}요일`;
  document.documentElement.style.setProperty("--task-size", `${data.fontSize / 12}rem`);
  document.documentElement.style.setProperty("--theme-color", data.themeColor);
  renderPlanner();
  renderHistory();
}

function switchTab(next) {
  if (next === tab) return;
  tab = next;
  const planner = tab === "planner";
  schedule.hidden = !planner;
  history.hidden = planner;
  byId("page-title").textContent = planner ? "일정" : "지난 일정";
  document.querySelectorAll("[data-tab]").forEach((node) => {
    if (node.dataset.tab === tab) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
}

function openEditor(details, trigger) {
  selection = details;
  editorTrigger = trigger;
  const content = byId("editor-content");
  const field = el(details.kind === "note" ? "textarea" : "input");
  field.id = "editor-field";
  const label = el("label");
  label.htmlFor = field.id;
  let hint;
  if (details.kind === "plans") {
    label.textContent = "일정 목록";
    field.value = plans(details.bucket, details.key).map((item) => item.title).join(", ");
    field.placeholder = "수영, 점심, 장보기";
    field.enterKeyHint = "done";
    hint = "쉼표로 항목을 나눠요. 항목을 지우고 저장하면 목록에서도 삭제돼요.";
  } else if (details.kind === "note") {
    label.textContent = "메모";
    field.value = data.note;
    field.placeholder = "메모를 입력하세요";
  } else {
    label.textContent = "일정 글자 크기";
    field.type = "range";
    field.min = "10";
    field.max = "24";
    field.value = String(data.fontSize);
    const preview = el("p", "hint");
    const updatePreview = () => {
      preview.textContent = `${field.value}pt · 수영, 점심, 장보기`;
      preview.style.fontSize = `${Number(field.value) / 12}rem`;
      field.setAttribute("aria-valuetext", `${field.value}포인트`);
    };
    field.addEventListener("input", updatePreview);
    updatePreview();
    const themeLabel = el("label", "theme-label", "테마 색상");
    const themeField = el("input");
    themeField.id = "theme-color-field";
    themeField.type = "color";
    themeField.value = data.themeColor;
    themeLabel.htmlFor = themeField.id;
    const themeValue = el("output", "theme-value", themeField.value.toUpperCase());
    themeValue.setAttribute("for", themeField.id);
    themeField.addEventListener("input", () => {
      themeValue.value = themeField.value.toUpperCase();
      document.documentElement.style.setProperty("--theme-color", themeField.value);
    });
    const colorControls = el("div", "theme-color-controls");
    colorControls.append(themeField, themeValue);
    content.replaceChildren(label, field, preview, themeLabel, colorControls);
  }
  if (details.kind !== "settings") {
    content.replaceChildren(label, field);
    if (hint) content.append(el("p", "hint", hint));
  }

  byId("editor-title").textContent = details.title;
  byId("form-error").hidden = true;
  dialog.showModal();
  field.focus();
}

function saveEditor(event) {
  event.preventDefault();
  const field = byId("editor-field");
  const { kind, bucket, key } = selection;
  let next = { ...data };
  if (kind === "plans") {
    const previous = new Map();
    for (const item of plans(bucket, key)) {
      if (!previous.has(item.title)) previous.set(item.title, []);
      previous.get(item.title).push(item);
    }
    const list = field.value.split(/[,，]/).map((title) => title.trim()).filter(Boolean)
      .map((title) => previous.get(title)?.shift() || { title, done: false });
    next[bucket] = { ...data[bucket] };
    if (list.length) next[bucket][key] = list;
    else delete next[bucket][key];
  } else if (kind === "note") {
    next.note = field.value.trim();
  } else {
    next.fontSize = Number(field.value);
    next.themeColor = byId("theme-color-field").value;
  }
  if (!commit(next)) return;
  render();
  if (kind === "plans") editorTrigger = byId(`row-${key}`)?.querySelector(".date-button");
  dialog.close();
}

function refreshDate() {
  const now = new Date();
  if (dayKey(now) === calendar.todayKey || dialog.open) return;
  calendar = getCalendar(now);
  render();
}

dialog.setAttribute("aria-labelledby", "editor-title");
dialog.addEventListener("close", () => {
  document.documentElement.style.setProperty("--theme-color", data.themeColor);
  refreshDate();
  if (editorTrigger?.isConnected) editorTrigger.focus({ preventScroll: true });
});
byId("close-editor").addEventListener("click", () => dialog.close());
byId("cancel").addEventListener("click", () => dialog.close());
byId("settings").addEventListener("click", (event) => openEditor({ kind: "settings", title: "설정" }, event.currentTarget));
byId("edit-note").addEventListener("click", (event) => openEditor({ kind: "note", title: "자유 메모" }, event.currentTarget));
byId("go-today").addEventListener("click", () => {
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  byId(`row-${calendar.todayKey}`)?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
});
form.addEventListener("submit", saveEditor);
document.querySelectorAll("[data-tab]").forEach((node) => node.addEventListener("click", () => switchTab(node.dataset.tab)));
document.querySelectorAll("[data-icon]").forEach(drawIcon);

data = readData();
calendar = getCalendar(new Date());
render();
window.addEventListener("focus", refreshDate);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshDate(); });
setInterval(refreshDate, 30000);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    // A cache failure still allows online use.
  });
}
