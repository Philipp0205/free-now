import { avatar } from "../avatars.js";
import { ICONS } from "../lib.js";
import { chatTopic, chatTopicList } from "../chat-store.js";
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

/** The header chip that opens the active-topics list: the topic count and an unread badge. Null when the circle has no topics. */
export function TopicsButton({ topics, A }) {
  if (!topics?.length) return null;
  const unread = topics.reduce((sum, topic) => sum + (topic.unread || 0), 0);
  return (
    <button class="text-btn chat-topics-btn" type="button" aria-label={TOPIC_COPY.topicsButtonLabel(topics.length, unread)} onClick={() => A.openTopicList()}>
      <span class="icon" dangerouslySetInnerHTML={{ __html: ICONS.list }} />
      <span class="topics-count" aria-hidden="true">{topics.length > 9 ? "9+" : String(topics.length)}</span>
    </button>
  );
}

/** The active-topics list: a sheet of topic cards, newest activity first. Picking one opens it. */
export function TopicList({ topics, A, when }) {
  if (!chatTopicList.value || !topics?.length) return null;
  return (
    <>
      <button class="scrim gif-scrim" type="button" aria-label={TOPIC_COPY.close} onClick={() => A.closeTopicList()} />
      <div class="sheet gif-sheet topic-list-sheet" role="dialog" aria-modal="true" aria-label={TOPIC_COPY.listTitle}>
        <div class="sheet-head">
          <div class="grabber" />
          <div class="sheet-intro"><h2>{TOPIC_COPY.listTitle}</h2></div>
        </div>
        <ul class="sheet-scroll topic-list">
          {topics.map((topic) => (
            <li key={topic.id}><TopicCard topic={topic} when={when(topic.lastActivity)} onOpen={() => { void A.openTopicFromList(topic.id); }} /></li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** One topic as a compact entry: title, who started it and when, replies, a few faces, the latest reply, unread. */
export function TopicCard({ topic, when, onOpen }) {
  const replies = TOPIC_COPY.replies(topic.replyCount);
  const unread = topic.unread ? TOPIC_COPY.unread(topic.unread) : "";
  return (
    <button class="topic-card" type="button" data-topic={topic.id} aria-label={TOPIC_COPY.cardLabel(topic.title, replies, unread)} onClick={onOpen}>
      <span class="topic-faces" aria-hidden="true">
        {topic.participants.slice(0, 3).map((person) => (
          <span key={person.id} ref={(node) => node?.replaceChildren(avatar(person, 28))} />
        ))}
      </span>
      <span class="topic-card-copy">
        <strong>{topic.title}</strong>
        <span class="topic-card-meta">
          {topic.starter ? `${TOPIC_COPY.startedBy(topic.starter.name)} · ` : ""}{replies}
          {when ? <time>{` · ${when}`}</time> : null}
        </span>
        {topic.lastReply ? <span class="topic-card-last">{TOPIC_COPY.lastReply(topic.lastReply.name, topic.lastReply.text)}</span> : null}
      </span>
      {topic.unread ? <span class="badge" aria-hidden="true">{topic.unread > 9 ? "9+" : String(topic.unread)}</span> : null}
    </button>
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
