import { avatar } from "../avatars.js";
import { ICONS } from "../lib.js";
import { chatTopic } from "../chat-store.js";
import { TOPIC_COPY, TOPIC_TEXT_MAX, TOPIC_TITLE_MAX } from "./topic-copy.js";
import { topicPayload } from "./topic-logic.js";

const keepFocus = (event) => event.preventDefault();

/** The Follow / Leave toggle in a topic's header. Pressed means you follow it. */
export function FollowButton({ topic, A }) {
  const following = Boolean(topic?.following);
  return (
    <button class="text-btn chat-follow" type="button" aria-pressed={following ? "true" : "false"} onClick={() => { void A.toggleFollow(); }}>
      {following ? TOPIC_COPY.leave : TOPIC_COPY.follow}
    </button>
  );
}

/** The New topic icon button, in the circle chat composer's action row. */
export function NewTopicButton({ A }) {
  return (
    <button class="topic-new" type="button" aria-label={TOPIC_COPY.newTopic} onMouseDown={keepFocus} onClick={() => A.openTopicSheet(null)}>
      <span class="icon" dangerouslySetInnerHTML={{ __html: ICONS.topic }} />
    </button>
  );
}

/** One card per topic at the end of the circle chat log: title, replies, a few faces, the latest reply, unread. */
export function TopicCards({ topics, A }) {
  if (!topics?.length) return null;
  return (
    <ul class="topic-cards" aria-label={TOPIC_COPY.topicsLabel}>
      {topics.map((topic) => <TopicCard key={topic.id} topic={topic} A={A} />)}
    </ul>
  );
}

function TopicCard({ topic, A }) {
  const replies = TOPIC_COPY.replies(topic.replyCount);
  const unread = topic.unread ? TOPIC_COPY.unread(topic.unread) : "";
  return (
    <li>
      <button class="topic-card" type="button" data-topic={topic.id} aria-label={TOPIC_COPY.cardLabel(topic.title, replies, unread)} onClick={() => { void A.openTopic(topic.id); }}>
        <span class="topic-faces" aria-hidden="true">
          {topic.participants.slice(0, 3).map((person) => (
            <span key={person.id} ref={(node) => node?.replaceChildren(avatar(person, 28))} />
          ))}
        </span>
        <span class="topic-card-copy">
          <strong>{topic.title}</strong>
          <span class="topic-card-meta">{replies}</span>
          {topic.lastReply ? <span class="topic-card-last">{TOPIC_COPY.lastReply(topic.lastReply.name, topic.lastReply.text)}</span> : null}
        </span>
        {topic.unread ? <span class="badge" aria-hidden="true">{topic.unread > 9 ? "9+" : String(topic.unread)}</span> : null}
      </button>
    </li>
  );
}

/** The new-topic sheet: a title and a first message. Same shape as the poll sheet. */
export function TopicSheet({ A }) {
  const draft = chatTopic.value;
  if (!draft) return null;
  const ready = Boolean(topicPayload(draft)) && !draft.busy;
  return (
    <>
      <button class="scrim gif-scrim" type="button" aria-label={TOPIC_COPY.cancel} onClick={() => A.closeTopicSheet()} />
      <form class="sheet gif-sheet poll-sheet topic-sheet" role="dialog" aria-modal="true" aria-label={TOPIC_COPY.sheetTitle} onSubmit={(event) => A.submitTopic(event)}>
        <div class="sheet-head">
          <div class="grabber" />
          <div class="sheet-intro">
            <h2>{TOPIC_COPY.sheetTitle}</h2>
            <p class="help">{TOPIC_COPY.sheetHelp}</p>
          </div>
        </div>
        <div class="sheet-scroll poll-scroll">
          <label class="sheet-label" for="topic-title">{TOPIC_COPY.titleLabel}</label>
          <input
            id="topic-title"
            class="sheet-control"
            type="text"
            maxlength={TOPIC_TITLE_MAX}
            autocomplete="off"
            placeholder={TOPIC_COPY.titlePlaceholder}
            value={draft.title}
            onInput={(event) => A.editTopicTitle(event.target.value)}
          />
          <label class="sheet-label" for="topic-text">{TOPIC_COPY.textLabel}</label>
          <textarea
            id="topic-text"
            class="sheet-control"
            rows="3"
            maxlength={TOPIC_TEXT_MAX}
            placeholder={TOPIC_COPY.textPlaceholder}
            value={draft.text}
            onInput={(event) => A.editTopicText(event.target.value)}
          />
          {draft.message ? <p class="help poll-note" role="alert">{draft.message}</p> : null}
        </div>
        <div class="sheet-dock poll-dock">
          <button class="btn ghost" type="button" onMouseDown={keepFocus} onClick={() => A.closeTopicSheet()}>{TOPIC_COPY.cancel}</button>
          <button class="btn topic-post" type="submit" disabled={!ready}>{draft.busy ? TOPIC_COPY.posting : TOPIC_COPY.post}</button>
        </div>
      </form>
    </>
  );
}
