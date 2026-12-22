import { appTz, el, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { PICK_DATE_ERROR, endBlock, paintBusyAt, repeatBlock } from "../composer.js";
import { planDayRange } from "../when.js";
import { whereInline } from "../where.js";
import { invitePeople } from "./private-event.js";
import { inviteField } from "./private-event-ui.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";

/** The editors that sit inside a plan row, in place of its value. Each returns the nodes the open row holds. */

/** Sets the time by hand and repaints the busy line. The open When row keeps its inputs. */
function setTime(value) {
  state.planTime = value;
  state.planOpen.touched.time = true;
  paintBusyAt();
}

/** The When row: date and time inputs, Any time, and the End time and end date, in one wrapping line. */
function whenInline() {
  const range = planDayRange(Date.now(), appTz());
  const date = el("input", {
    id: "plan-date", class: "sheet-control", type: "date", min: range.min, max: range.max, value: state.planDate || "", "aria-label": "Date",
    onchange: (event) => {
      state.planDate = event.target.value;
      state.planOpen.touched.date = true;
      if (state.error === PICK_DATE_ERROR) state.error = "";
      render();
    },
  });
  const time = el("input", {
    id: "plan-time", class: "sheet-control", type: "time", value: state.planTime, "data-empty": state.planTime ? null : "true", "aria-label": "Time",
    oninput: (event) => setTime(markEmpty(event.target).value),
  });
  const clear = el("button", { id: "plan-any-time", class: "btn ghost", type: "button", text: "Any time", onclick: () => { setTime(""); time.value = ""; markEmpty(time); } });
  return [el("div", { id: "plan-when-editor", class: "prow-edit" }, [date, time, clear, endBlock(true)])];
}

/** A plain one-line or growing text field for the Details and Link rows. */
function textInline(tag, id, label, key, attrs) {
  const field = el(tag, {
    id,
    class: "prow-input",
    "aria-label": label,
    autocomplete: "off",
    oninput: (event) => { state.planDraft[key] = event.target.value; },
    ...attrs,
  });
  field.value = state.planDraft[key];
  return [field];
}

const detailsInline = () => textInline("textarea", "sheet-description", "Details", "description", { rows: "1", maxlength: "280", placeholder: C.rows.description.hint });
const linkInline = () => textInline("input", "sheet-link", "Link", "link", { type: "url", inputmode: "url", autocapitalize: "off", autocorrect: "off", spellcheck: "false", maxlength: "500", placeholder: C.rows.link.hint });

/** The Who row: picked friends as chips, the search input, and the list of the rest as a dropdown. */
function whoInline() {
  const people = invitePeople(state.me?.circle?.members, null, state.me?.user?.id);
  return inviteField(state.inviteDraft, people, true) || [];
}

const EDITORS = {
  when: whenInline,
  repeat: () => [repeatBlock()],
  place: () => whereInline(state.planWhere),
  description: detailsInline,
  link: linkInline,
  who: whoInline,
};

/** The nodes that replace the value of the row `key` while it is open. */
export const inlineEditor = (key) => EDITORS[key]();
