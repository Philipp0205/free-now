import { state } from "../state.js";
import { api } from "../session.js";
import { render } from "../render.js";
import { navigate } from "../native.js";
import { tick } from "../replies.js";
import { scheduleErrorClear } from "../lib.js";
import { APP_VERSION } from "../app.js";
import { forgetRain } from "../emoji-rain.js";
import { setChat } from "../chat-store.js";
import { dropChatScreen, openChat } from "../chat.js";
import { newTopicDraft, topicErrorText, topicPayload } from "./topic-logic.js";
import { TOPIC_COPY } from "./topic-copy.js";

/** Writes the sheet's draft to `state` and the signal. Only the sheet repaints; no app render() while typing. */
function setDraft(draft) {
  state.chatTopic = draft;
  setChat({ chatTopic: draft });
}

/** Opens the new-topic sheet in the circle chat. From a message it starts a topic out of that message. */
export function openTopicSheet(from = null) {
  if (state.chat?.kind !== "circle") return;
  tick();
  state.chatTopic = newTopicDraft(from);
  Object.assign(state, { chatReactFor: null, chatWho: null });
  setChat({ chatTopic: state.chatTopic, chatReactFor: null, chatWho: null });
  // render() so the scroll lock, the Back entry and the focus rules apply like any other sheet.
  render();
  document.getElementById("topic-title")?.focus({ preventScroll: true });
}

/** Opens the active-topics list over the circle chat. */
export function openTopicList() {
  if (state.chat?.kind !== "circle") return;
  state.chatTopicList = true;
  setChat({ chatTopicList: true });
  render();
}

/** Closes the active-topics list. */
export function closeTopicList() {
  if (!state.chatTopicList) return false;
  state.chatTopicList = false;
  setChat({ chatTopicList: false });
  render();
  document.querySelector(".chat-topics-btn")?.focus({ preventScroll: true });
  return true;
}

/** Opens a topic picked from the list: the list closes first. */
export function openTopicFromList(id) {
  state.chatTopicList = false;
  setChat({ chatTopicList: false });
  return openTopic(id);
}

/** Closes the sheet and drops the draft. */
export function closeTopicSheet() {
  if (!state.chatTopic) return false;
  state.chatTopic = null;
  setChat({ chatTopic: null });
  render();
  document.querySelector(".topic-new")?.focus({ preventScroll: true });
  return true;
}

export function editTopicTitle(title) {
  if (state.chatTopic) setDraft({ ...state.chatTopic, title });
}

export function editTopicText(text) {
  if (state.chatTopic) setDraft({ ...state.chatTopic, text });
}

/** Starts the topic. On success the sheet closes and the new topic opens; a failure keeps the sheet with the reason. */
export async function submitTopic(event) {
  event.preventDefault();
  const draft = state.chatTopic;
  const body = draft && !draft.busy ? topicPayload(draft) : null;
  if (!body) return;
  tick();
  setDraft({ ...draft, busy: true, message: "" });
  try {
    const result = (await api("/api/circles/chat/topics", { method: "POST", body: { ...body, appVersion: APP_VERSION } })).chat;
    state.chatTopic = null;
    setChat({ chatTopic: null });
    await openTopic(result.topic.id);
  } catch (error) {
    if (error.status === 401) return;
    if (state.chatTopic) setDraft({ ...draft, busy: false, message: topicErrorText(error) });
  }
}

/** Opens a topic's thread. Back returns to the circle chat. */
export function openTopic(id) {
  const thread = state.chat?.kind === "circle" ? state.chatThread : null;
  circleStash = thread ? { circleId: state.circleId, thread } : null;
  return openChat({ kind: "topic", id });
}

/** The circle chat thread a topic was opened from, so Back can show it at once. */
let circleStash = null;

/** Takes the stashed circle thread if it belongs to the circle that is open now. */
function takeCircleThread() {
  const stash = circleStash;
  circleStash = null;
  return stash && stash.circleId === state.circleId ? stash.thread : null;
}

/** Back from a topic: the circle chat again. The thread we left shows at once and refreshes in the background. */
export function closeTopic() {
  forgetRain();
  dropChatScreen();
  const cached = takeCircleThread();
  Object.assign(state, {
    chat: { kind: "circle" },
    chatThread: cached,
    chatDraft: "",
    chatMention: null,
    chatReactFor: null,
    chatWho: null,
    chatReplyTo: null,
    chatEdit: null,
    chatStick: true,
  });
  void navigate(render, "pop");
  void openChat({ kind: "circle" }, { warm: Boolean(cached) });
}

/** Follow or Leave. The button flips at once and goes back if the server says no. */
export async function toggleFollow() {
  const topic = state.chatThread?.topic;
  if (!topic) return;
  const following = !topic.following;
  topic.following = following;
  render();
  try {
    await api(`/api/topics/${encodeURIComponent(topic.id)}/follow`, { method: "POST", body: { following } });
  } catch (error) {
    topic.following = !following;
    if (error.status === 401) return;
    state.error = TOPIC_COPY.followFailed;
    scheduleErrorClear();
    render();
  }
}
