import { state } from "../state.js";
import { api } from "../session.js";
import { chatTargetUrl } from "../alerts.js";
import { tick } from "../replies.js";
import { run } from "../lib.js";
import { chatPinAt, setChat } from "../chat-store.js";

/** Pins the message, or unpins it when it is pinned, then reloads the thread so everyone's list matches the server. */
export async function togglePin(message) {
  const on = !(state.chatThread?.pins || []).includes(message.id);
  tick();
  Object.assign(state, { chatReactFor: null, chatWho: null });
  setChat({ chatReactFor: null, chatWho: null });
  if (on) chatPinAt.value = 0;
  await run(async () => {
    await api(`/api/messages/${encodeURIComponent(message.id)}/pin`, { method: on ? "PUT" : "DELETE" });
    if (state.chat) state.chatThread = (await api(chatTargetUrl(state.chat))).chat;
  });
}
