"use strict";

const storageKey = `simple-todo:v1:${new URL("./", location.href).pathname}`;
const weekday = ["일", "월", "화", "수", "목", "금", "토"];
const defaultThemeColor = "#4438ad";
const emptyData = { days: {}, months: {}, note: "", fontSize: 100, themeColor: defaultThemeColor };
const byId = (id) => document.getElementById(id);
const dialog = byId("editor");
const form = byId("editor-form");
const schedule = byId("planner");
const history = byId("history");
const expanded = new Set();
const collapsedMonths = new Map();
let data = emptyData;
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
  check: '<path d="m5 12 4 4L19 6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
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
    const fontSize = Number.isInteger(saved.fontSize) && saved.fontSize >= 80 && saved.fontSize <= 150 ? saved.fontSize : 100;
    const themeColor = /^#[0-9a-f]{6}$/i.test(saved.themeColor) ? saved.themeColor : defaultThemeColor;
    return { ...saved, fontSize, themeColor };
  } catch {
    storageUnreadable = true;
    notify("저장된 일정을 열 수 없습니다. 브라우저 저장 공간을 확인해 주세요.");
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
    const message = "저장에 실패했습니다. 브라우저 저장 공간을 확인해 주세요.";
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

let activePlanCancel = null;

function planRow(bucket, key, suffix) {
    const monthly = bucket === "months";
    const today = key === calendar.todayKey;

    const row = el(
        "div",
        `plan-row ${monthly ? "month-row" : ""} ${today ? "today-row" : ""}`
    );

    row.id = `row-${key}`;

    const title = monthly
        ? monthLabel(key, true)
        : fullDayLabel(key);

    const dateArea = el("div", "date-area");

    const date = button(
        "date-button",
        monthly ? monthLabel(key) : dayLabel(key),
        startEditing
    );

    date.setAttribute("aria-label", `${title} 일정 편집`);

    if (today) {
        date.setAttribute("aria-current", "date");
    }

    if (suffix) {
        date.append(el("small", "", suffix));
    }

    dateArea.append(date);

    const items = el("div", "items");

    // 평상시 일정 표시
    for (const [index, item] of plans(bucket, key).entries()) {
        const task = button("item", "", event => {
            const list = plans(bucket, key);

            if (!list[index]) return;

            const nextItem = {
                ...list[index],
                done: !list[index].done
            };

            const nextList = list.map((entry, position) =>
                position === index ? nextItem : entry
            );

            if (commit({
                ...data,
                [bucket]: {
                    ...data[bucket],
                    [key]: nextList
                }
            })) {
                updateItemButton(
                    event.currentTarget,
                    nextItem
                );
            }
        });

        updateItemButton(task, item);
        items.append(task);
    }

    row.append(dateArea, items);

// 일정 편집 시작
function startEditing() {
    if (row.classList.contains("editing")) return;
    if (activePlanCancel) activePlanCancel();

    row.classList.add("editing");

    const editor = el("textarea", "inline-input plan-editor");

    editor.value = plans(bucket, key)
        .map(item => item.title)
        .join(", ");

    editor.placeholder = "아침, 점심, 저녁";
    editor.setAttribute("aria-label", "일정 목록");

    const actions = el("div", "inline-actions");

    // 저장 버튼
    const save = button("inline-button", "", saveEditing);
    save.append(icon("check"));
    save.setAttribute("aria-label", "일정 저장");

    // 취소 버튼
    const cancel = button("inline-button", "", cancelEditing);
    cancel.append(icon("close"));
    cancel.setAttribute("aria-label", "편집 취소");

    actions.append(save, cancel);
    dateArea.append(actions);

    items.hidden = true;
    row.append(editor);

    activePlanCancel = cancelEditing;

    // 입력란 높이 자동 조정
    function resizeEditor() {
        editor.style.height = "auto";
        editor.style.height = `${
            editor.scrollHeight + editor.offsetHeight - editor.clientHeight
        }px`;
    }

    editor.addEventListener("input", resizeEditor);

    editor.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) {
            event.preventDefault();
            saveEditing();
        }
    });

    resizeEditor();
    editor.focus();

    // 일정 저장
    function saveEditing() {
        const previous = new Map();

        for (const item of plans(bucket, key)) {
            if (!previous.has(item.title)) {
                previous.set(item.title, []);
            }

            previous.get(item.title).push(item);
        }

        const list = editor.value
            .split(/[,，]/)
            .map(title => title.trim())
            .filter(Boolean)
            .map(title =>
                previous.get(title)?.shift() ||
                { title, done: false }
            );

        const next = {
            ...data,
            [bucket]: {
                ...data[bucket]
            }
        };

        if (list.length) {
            next[bucket][key] = list;
        } else {
            delete next[bucket][key];
        }

        if (commit(next)) {
            activePlanCancel = null;
            render();

            byId(`row-${key}`)
                ?.querySelector(".date-button")
                ?.focus({ preventScroll: true });
        }
    }

    // 일정 편집 취소
    function cancelEditing() {
        row.classList.remove("editing");

        editor.remove();
        actions.remove();

        items.hidden = false;
        activePlanCancel = null;
    }
  }
    return row;
}

function renderPlanner() {
    const daily = document.createDocumentFragment();
    let lastYear = String(calendar.today.getFullYear());

    for (const [key, days] of calendar.groups) {
      const year = key.slice(0, 4);

      if (year !== lastYear) {
        daily.append(el("h2", "year-marker", year + "년"));
        lastYear = year;
      }

        const card = el("section", "month-card");
        card.setAttribute("aria-label", monthLabel(key, true));

        const monthRow = planRow("months", key, "");

        const dates = el("div", "month-dates");
        dates.id = `dates-${key}`;

        // 현재 월만 기본적으로 펼쳐 놓기
        if (!collapsedMonths.has(key)) {
            collapsedMonths.set(
                key,
                key !== calendar.todayKey.slice(0, 7)
            );
        }

        dates.hidden = collapsedMonths.get(key);

        const toggle = button(
            "month-toggle",
            "",
            () => {
                dates.hidden = !dates.hidden;

                collapsedMonths.set(key, dates.hidden);

                updateToggle();
            }
        );

        toggle.setAttribute("aria-controls", dates.id);

        function updateToggle() {
            toggle.replaceChildren(
                icon(dates.hidden ? "chevronRight" : "chevronDown")
            );

            toggle.setAttribute(
                "aria-expanded",
                String(!dates.hidden)
            );

            toggle.setAttribute(
                "aria-label",
                dates.hidden ? "날짜별 일정 펼치기" : "날짜별 일정 접기"
            );
        }

        updateToggle();

        const monthDateArea = monthRow.querySelector(".date-area");
        const monthDateButton = monthDateArea.querySelector(".date-button");

        const monthHeading = el("div", "month-heading");
        monthHeading.append(toggle, monthDateButton);
        monthDateArea.prepend(monthHeading);

        card.append(monthRow);

        for (const day of days) {
            if (day.weekday === 1) {
                const divider = el("div", "week-marker");
                divider.setAttribute("aria-hidden", "true");
                dates.append(divider);
            }

            dates.append(
                planRow("days", day.key, weekday[day.weekday])
            );
        }

        card.append(dates);
        daily.append(card);
    }

    byId("daily").replaceChildren(daily);
  
  const months = document.createDocumentFragment();
  let card = el("div", "month-card");

  for (const key of calendar.future) {
      const year = key.slice(0, 4);

      if (year !== lastYear) {
        if (card.childElementCount) {
            months.append(card);
        }

        months.append(el("h2", "year-marker", year + "년"));
        card = el("div", "month-card");

        lastYear = year;
      }

      card.append(planRow("months", key, ""));
  }

if (card.childElementCount) {
    months.append(card);
}

byId("monthly").replaceChildren(months);

  byId("note-preview").textContent = data.note || "메모 추가";
  byId("note-preview").classList.toggle("has-note", Boolean(data.note));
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
    empty.append(icon("archive"), el("h2", "", "지난 일정이 없습니다"));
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
  if (activePlanCancel) activePlanCancel();
  const current = calendar.today;
  byId("banner-date").textContent = `${current.getFullYear()}년 ${current.getMonth() + 1}월 ${current.getDate()}일 ${weekday[current.getDay()]}요일`;
  document.documentElement.style.setProperty("--font-scale", `${data.fontSize}%`);
  document.documentElement.style.setProperty("--font-ratio", data.fontSize / 100);
  document.documentElement.style.setProperty("--theme-color", data.themeColor);
  renderPlanner();
  renderHistory();
}

function switchTab(next) {
  if (next === tab) return;
  if (activePlanCancel) activePlanCancel();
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
    editorTrigger = trigger;
    const content = byId("editor-content");
    const field = el("input");
    field.id = "editor-field";
    const label = el("label");
    label.htmlFor = field.id;
    label.textContent = "전체 글자 크기";
    field.type = "range";
    field.min = "80";
    field.max = "150";
    field.step = "5";
    field.value = String(data.fontSize);
    const preview = el("p", "hint");
    const updatePreview = () => {
        preview.textContent =
            `${field.value}%`;
        document.documentElement.style.setProperty("--font-scale", `${field.value}%`);
        document.documentElement.style.setProperty("--font-ratio", Number(field.value) / 100);
        field.setAttribute( "aria-valuetext", `${field.value}퍼센트`);
    };
    field.addEventListener("input", updatePreview);
    updatePreview();
    const themeLabel = el( "label", "theme-label", "테마 색상");
    const themeField = el("input");
    themeField.id = "theme-color-field";
    themeField.type = "color";
    themeField.value = data.themeColor;
    themeLabel.htmlFor = themeField.id;
    const themeValue = el("output", "theme-value", themeField.value.toUpperCase());
    themeValue.setAttribute("for", themeField.id);
    themeField.addEventListener("input", () => {
        themeValue.value =
            themeField.value.toUpperCase();
        document.documentElement.style.setProperty("--theme-color", themeField.value);
    });
    const colorControls = el("div", "theme-color-controls");
    colorControls.append(themeField, themeValue);
    content.replaceChildren(
        label,
        field,
        preview,
        themeLabel,
        colorControls
    );
    byId("editor-title").textContent = details.title;
    byId("form-error").hidden = true;
    dialog.showModal();
    field.focus();
}

function saveEditor(event) {
    event.preventDefault();
    const field = byId("editor-field");
    const next = {
        ...data,
        fontSize: Number(field.value),
        themeColor: byId("theme-color-field").value
    };
    if (!commit(next)) return;
    render();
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
    document.documentElement.style.setProperty("--font-scale", `${data.fontSize}%`);
    document.documentElement.style.setProperty("--font-ratio", data.fontSize / 100);
    refreshDate();
    if (editorTrigger?.isConnected) editorTrigger.focus({ preventScroll: true });
});
byId("close-editor").addEventListener("click", () => dialog.close());
byId("cancel").addEventListener("click", () => dialog.close());
byId("settings").addEventListener("click", (event) => openEditor({ kind: "settings", title: "설정" }, event.currentTarget));

const noteInput = byId("note-input");
const notePreview = byId("note-preview");
const editNote = byId("edit-note");
const saveNote = byId("save-note");
const cancelNote = byId("cancel-note");

function resizeNote() {
    noteInput.style.height = "auto";
    noteInput.style.height = `${noteInput.scrollHeight}px`;
}

function setNoteEditing(editing) {
    notePreview.hidden = editing;
    noteInput.hidden = !editing;

    editNote.hidden = editing;
    saveNote.hidden = !editing;
    cancelNote.hidden = !editing;

    if (editing) {
        noteInput.value = data.note;
        resizeNote();
        noteInput.focus();
    } else {
        editNote.focus({ preventScroll: true });
    }
}

editNote.addEventListener("click", () => {
    setNoteEditing(true);
});

saveNote.addEventListener("click", () => {
    const next = {
        ...data,
        note: noteInput.value.trim()
    };

    if (commit(next)) {
        notePreview.textContent = data.note || "메모 추가";
        notePreview.classList.toggle(
            "has-note",
            Boolean(data.note)
        );

        setNoteEditing(false);
    }
});

cancelNote.addEventListener("click", () => {
    setNoteEditing(false);
});

noteInput.addEventListener("input", resizeNote);

window.addEventListener("resize", () => {
    if (!noteInput.hidden) resizeNote();
});
byId("go-today").addEventListener("click", () => {
    const key = calendar.todayKey.slice(0, 7);
    const dates = byId(`dates-${key}`);
    if (dates?.hidden) {
        byId(`row-${key}`)
            ?.querySelector(".month-toggle")
            ?.click();
    }
    const smooth = !window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;
    byId(`row-${calendar.todayKey}`)?.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "start"
    });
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
