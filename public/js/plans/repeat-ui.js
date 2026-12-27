import { appTz, el } from "../lib.js";
import { planDayRange } from "../when.js";
import { NTH_OPTIONS, REPEAT_COPY, UNIT_OPTIONS, WEEK, customLabel, presetLabel, repeatsLine, ruleSummary } from "./repeat-copy.js";
import { dayFacts, panelFromRule, repeatRule, ruleFromPanel } from "./repeat-rule.js";

const todayIn = () => planDayRange(Date.now(), appTz()).today;

/** The quiet summary line ("Every 2 weeks on Mon") on a card or in the detail sheet, or null when the plan does not repeat. */
export function repeatMarker(item, className = "repeat-line") {
  const text = repeatsLine(item?.recurrence, todayIn());
  return text ? el("p", { class: className, text }) : null;
}

const options = (list, current) => list.map((option) => el("option", { value: option.value, text: option.label, selected: String(option.value) === String(current) }));

/** The preset options for a date, plus the current custom rule (when there is one) and Custom... itself. */
function selectOptions(draft, date) {
  const { weekday, nth } = dayFacts(date);
  const list = [
    { value: "never", label: REPEAT_COPY.never },
    { value: "daily", label: presetLabel("daily") },
    { value: "weekly", label: presetLabel("weekly", weekday) },
    { value: "monthly", label: presetLabel("monthly", weekday, nth) },
  ];
  if (draft.kind === "custom") list.push({ value: "custom-set", label: customLabel(draft.rule, todayIn()) });
  list.push({ value: "custom", label: REPEAT_COPY.custom });
  return list;
}

/** What the select shows: Custom... while the editor is open, else the current choice. */
function shownValue(draft) {
  if (draft.open) return "custom";
  return draft.kind === "custom" ? "custom-set" : draft.kind;
}

function choose(draft, value, date, rerender) {
  if (value === "custom") {
    draft.open = true;
    draft.panel = panelFromRule(repeatRule(draft, date), date);
  } else {
    draft.open = false;
    if (value !== "custom-set") Object.assign(draft, { kind: value, rule: null });
  }
  rerender();
}

/**
 * The Repeats picker: a select of presets for `date`, a one-line summary and, after Custom..., an inline editor.
 * `draft` is changed in place; `rerender` paints again. `idBase` keeps ids apart between the create and edit sheets.
 */
export function repeatField(draft, date, rerender, idBase = "plan-repeat") {
  const select = el("select", {
    id: idBase,
    class: "sheet-control",
    onchange: (event) => choose(draft, event.target.value, date, rerender),
  }, options(selectOptions(draft, date), shownValue(draft)));
  select.value = shownValue(draft);
  const summary = ruleSummary(repeatRule(draft, date), todayIn());
  return el("div", { class: "sheet-group repeat-picker" }, [
    el("label", { class: "sheet-group" }, [
      el("span", { class: "sheet-label", text: REPEAT_COPY.label }),
      select,
    ]),
    summary && !draft.open ? el("p", { class: "repeat-summary", id: `${idBase}-summary`, text: summary }) : null,
    draft.open ? repeatPanel(draft, date, rerender, idBase) : null,
  ]);
}

/** The inline editor: Every N unit, weekday chips or month choice, Ends, then Done and Cancel. */
function repeatPanel(draft, date, rerender, idBase) {
  const panel = draft.panel;
  const done = () => {
    const rule = ruleFromPanel(panel, date);
    if (!rule) panel.error = REPEAT_COPY.problem;
    else Object.assign(draft, { kind: "custom", rule, open: false });
    rerender();
  };
  return el("div", { class: "repeat-panel", id: `${idBase}-panel` }, [
    intervalRow(panel, rerender, idBase),
    panel.unit === "weekly" ? weekChips(panel, rerender) : null,
    panel.unit === "monthly" ? monthRow(panel, date, rerender, idBase) : null,
    endRow(panel, date, rerender, idBase),
    panel.error ? el("p", { class: "repeat-error", role: "alert", text: panel.error }) : null,
    el("div", { class: "repeat-actions" }, [
      el("button", { class: "btn", type: "button", text: REPEAT_COPY.done, onclick: done }),
      el("button", { class: "btn ghost", type: "button", text: REPEAT_COPY.cancel, onclick: () => { draft.open = false; rerender(); } }),
    ]),
  ]);
}

function numberInput(id, label, value, min, max, onValue) {
  return el("input", {
    id, class: "sheet-control repeat-number", type: "number", inputmode: "numeric", min: String(min), max: String(max),
    value, "aria-label": label, oninput: (event) => onValue(event.target.value),
  });
}

function selectOf(id, label, list, current, onValue) {
  const select = el("select", { id, class: "sheet-control", "aria-label": label, onchange: (event) => onValue(event.target.value) }, options(list, current));
  select.value = String(current);
  return select;
}

function intervalRow(panel, rerender, idBase) {
  return el("div", { class: "repeat-row" }, [
    el("span", { class: "sheet-label", text: REPEAT_COPY.every }),
    numberInput(`${idBase}-interval`, REPEAT_COPY.every, panel.interval, 1, 99, (value) => { panel.interval = value; }),
    selectOf(`${idBase}-unit`, REPEAT_COPY.unit, UNIT_OPTIONS, panel.unit, (value) => { panel.unit = value; rerender(); }),
  ]);
}

function weekChips(panel, rerender) {
  return el("div", { class: "repeat-days", role: "group", "aria-label": REPEAT_COPY.daysLabel }, WEEK.map((day) => {
    const on = panel.days.includes(day.value);
    return el("button", {
      type: "button",
      class: on ? "chip on" : "chip",
      "aria-pressed": on ? "true" : "false",
      text: day.short,
      onclick: () => {
        panel.days = on ? panel.days.filter((value) => value !== day.value) : [...panel.days, day.value];
        rerender();
      },
    });
  }));
}

function monthRow(panel, date, rerender, idBase) {
  const modes = [{ value: "day", label: `On day ${panel.monthDay}` }, { value: "nth", label: REPEAT_COPY.onThe }];
  const weekdays = WEEK.map((day) => ({ value: day.value, label: day.long }));
  return el("div", { class: "repeat-row" }, [
    selectOf(`${idBase}-month-mode`, REPEAT_COPY.monthDayMode, modes, panel.monthMode, (value) => { panel.monthMode = value; rerender(); }),
    panel.monthMode === "nth" ? selectOf(`${idBase}-nth`, REPEAT_COPY.nthLabel, NTH_OPTIONS, panel.nth, (value) => { panel.nth = value; }) : null,
    panel.monthMode === "nth" ? selectOf(`${idBase}-weekday`, REPEAT_COPY.weekdayLabel, weekdays, panel.weekday, (value) => { panel.weekday = value; }) : null,
  ]);
}

function endRow(panel, date, rerender, idBase) {
  const modes = [
    { value: "never", label: REPEAT_COPY.endNever },
    { value: "until", label: REPEAT_COPY.endOn },
    { value: "count", label: REPEAT_COPY.endAfter },
  ];
  return el("div", { class: "repeat-row" }, [
    el("span", { class: "sheet-label", text: REPEAT_COPY.ends }),
    selectOf(`${idBase}-end`, REPEAT_COPY.ends, modes, panel.endMode, (value) => { panel.endMode = value; rerender(); }),
    panel.endMode === "until"
      ? el("input", { id: `${idBase}-until`, class: "sheet-control", type: "date", min: date, value: panel.until, "aria-label": REPEAT_COPY.endsOnLabel, oninput: (event) => { panel.until = event.target.value; } })
      : null,
    panel.endMode === "count" ? numberInput(`${idBase}-count`, REPEAT_COPY.endsAfterLabel, panel.count, 1, 999, (value) => { panel.count = value; }) : null,
    panel.endMode === "count" ? el("span", { class: "sheet-label", text: REPEAT_COPY.times }) : null,
  ]);
}

/** The "Stop repeating" button for the edit sheet. A plain button, never a submit. */
export function stopRepeatButton(onclick) {
  return el("button", { class: "btn ghost", type: "button", text: REPEAT_COPY.stop, onclick });
}
