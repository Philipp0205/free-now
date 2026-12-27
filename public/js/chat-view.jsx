import { render } from "preact";
import { findMentions, GOBLIN, REACTIONS, SPONTI } from "./mentions.js";
import { messageParts } from "./chat/message-parts.js";
import { clockText, zonedParts } from "./when.js";
import { ICONS } from "./lib.js";
import {
  EDIT_CANCEL,
  EDIT_FIELD_LABEL,
  EDIT_LABEL,
  EDIT_SAVE,
  EDITED_LABEL,
  MUTE_CHAT_LABEL,
  PHOTO_LOADING,
  PHOTO_PICK_LABEL,
  PHOTO_REMOVE_LABEL,
  PHOTO_SENDING,
  PHOTO_STAGED,
  PHOTO_UNAVAILABLE,
  PIN_BAR_LABEL,
  PIN_LABEL,
  REACT_LABEL,
  UNMUTE_CHAT_LABEL,
  UNPIN_LABEL,
} from "./chat/chat-copy.js";
import { pinnedMessages, pinPreview, pinSlot } from "./chat/pins.js";
import { DM_COPY } from "./chat/dm-copy.js";
import { badgeText } from "./chat/dm-logic.js";
import { PollSheet, PollBody } from "./chat/poll-view.jsx";
import { WaButton, WaCard, WaSheet } from "./chat/wa-view.jsx";
import { BillSheet, BillBody } from "./chat/bill-view.jsx";
import { FollowButton, NewTopicButton, TopicCard, TopicList, TopicSheet, TopicsButton } from "./chat/topic-view.jsx";
import { timelineItems } from "./chat/topic-logic.js";
import { TOPIC_COPY } from "./chat/topic-copy.js";
import { BILL_START_LABEL } from "./chat/bill-copy.js";
import { POLL_START_LABEL } from "./chat/poll-copy.js";
import { chatPhotoSignal } from "./chat/photo-cache.js";
import { openLightbox } from "./plans/event-photo-ui.js";
import { PHOTO_COPY } from "./plans/event-photo-copy.js";
import {
  canReact,
  canReply,
  chatDraft,
  chatEdit,
  chatFlash,
  chatGif,
  chatGifOn,
  chatMeId,
  chatMeName,
  chatMention,
  chatPhoto,
  chatPicker,
  chatPinAt,
  chatReactFor,
  chatReplyTo,
  chatStatus,
  chatThread,
  chatWho,
  flushChat,
  mentionChoices,
  swipeSignal,
} from "./chat-store.js";

/** The chat actions, handed over by chat.js when the view mounts. They write `state` and the signals. */
let A = null;

/** Mounts the chat screen into the host. The host itself is the `.chat-screen` section, owned by chat.js. */
export function mountChatView(host, actions) {
  A = actions;
  render(<ChatScreen />, host);
  flushChat();
}

/** Paints the signals into the host now. The same component, so nothing remounts. */
export function paintChatView(host) {
  if (A) render(<ChatScreen />, host);
  flushChat();
}

export function unmountChatView(host) {
  render(null, host);
  A = null;
}

const keepFocus = (event) => event.preventDefault();

function Icon({ name }) {
  return <span class="icon" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

function ChatScreen() {
  const { thread } = chatThread.value;
  const status = chatStatus.value;
  return (
    <>
      {status ? <p class="status-banner" role="status">{status}</p> : null}
      <header class="chat-head">
        <button class="text-btn chat-back" type="button" onClick={() => A.closeChat()}>Back</button>
        <div class="chat-head-title">
          {thread && thread.kind !== "circle" && thread.kind !== "dm" && thread.kind !== "topic" ? (
            <h1>
              <button class="chat-title" type="button" aria-label="Event details" onClick={() => A.openDetails()}>{thread.title || "Chat"}</button>
            </h1>
          ) : (
            <h1>{thread?.title || A.target()?.name || "Chat"}</h1>
          )}
          {thread?.kind === "topic" ? (
            <FollowButton topic={thread.topic} A={A} />
          ) : thread ? (
            <>
              <WaButton thread={thread} />
              <button
              class="text-btn chat-mute"
              type="button"
              aria-label={thread.muted ? UNMUTE_CHAT_LABEL : MUTE_CHAT_LABEL}
              aria-pressed={thread.muted ? "true" : "false"}
              onClick={() => { void A.toggleMute(); }}
            >
              <Icon name={thread.muted ? "bell-off" : "bell"} />
            </button>
            </>
          ) : null}
        </div>
        {thread?.kind === "circle" ? (
          <div class="chat-head-actions"><TopicsButton topics={thread.topics} A={A} /><MessagesButton /></div>
        ) : null}
      </header>
      <PinBar />
      <WaCard thread={thread} />
      <ChatLog />
      {thread?.removed ? (
        <p class="chat-closed">You were removed from this event.</p>
      ) : thread?.closed ? (
        <p class="chat-closed">This chat is closed.</p>
      ) : (
        <Composer />
      )}
      <GifSheet />
      <PollSheet A={A} />
      <WaSheet />
      <TopicSheet A={A} />
      {thread?.kind === "circle" ? <TopicList topics={thread.topics} A={A} when={messageWhen} /> : null}
      <BillSheet A={A} />
    </>
  );
}

/** The circle chat's way into the private messages inbox, with the unread count of all conversations. */
function MessagesButton() {
  const unread = A.dmUnread();
  return (
    <button class="text-btn chat-msgs" type="button" aria-label={DM_COPY.messagesLabel(unread)} onClick={() => { void A.openInbox(); }}>
      {DM_COPY.messages}
      {unread ? <span class="badge" aria-hidden="true">{badgeText(unread)}</span> : null}
    </button>
  );
}

/** The slim bar under the header: the current pin (author and one line), a count when there are several, and an unpin button. */
function PinBar() {
  const pins = pinnedMessages(chatThread.value.thread);
  if (!pins.length) return null;
  const slot = pinSlot(chatPinAt.value, pins.length);
  const pin = pins[slot];
  const live = canReact();
  return (
    <div class="pin-bar" style={pin.color ? `--person:${pin.color}` : undefined}>
      <button
        class="pin-bar-main"
        type="button"
        aria-label={`${PIN_BAR_LABEL}, ${pin.mine ? "you" : pin.name}: ${pinPreview(pin)}`}
        onClick={() => { A.jumpToMessage(pin.id); chatPinAt.value = pinSlot(slot + 1, pins.length); }}
      >
        <strong>{pin.mine ? "You" : pin.name}</strong>
        <span class="pin-text">{pinPreview(pin)}</span>
        {pins.length > 1 ? <span class="pin-count">{`${slot + 1}/${pins.length}`}</span> : null}
      </button>
      {live ? (
        <button class="pin-bar-unpin" type="button" aria-label={`${UNPIN_LABEL} message`} onClick={() => { void A.togglePin(pin); }}>
          <Icon name="close" />
        </button>
      ) : null}
    </div>
  );
}

function ChatLog() {
  const { thread } = chatThread.value;
  return (
    <div class="chat-log" id="chat-log" onScroll={(event) => A.onLogScroll(event)}>
      {thread
        ? (thread.kind === "circle" ? timelineItems(thread.messages, thread.topics) : thread.messages.map((message, index) => ({ message, index }))).map((item) => (
            item.topic
              ? <div class="topic-inline" key={`t${item.topic.id}`}><TopicCard topic={item.topic} when={messageWhen(item.topic.lastActivity || item.topic.createdAt)} onOpen={() => { void A.openTopic(item.topic.id); }} /></div>
              : item.message.system
                ? <SystemLine key={item.message.id ?? `i${item.index}`} message={item.message} />
                : <MessageRow key={item.message.id ?? `i${item.index}`} message={item.message} />
          ))
        : <p class="help">Loading…</p>}
    </div>
  );
}

function messageWhen(ms) {
  const part = zonedParts(ms);
  const today = zonedParts(Date.now());
  const hm = clockText(part.hour, part.minute);
  if (part.day === today.day) return hm;
  return `${part.day.slice(5)} ${hm}`;
}

/** A system line such as "Ada is in": still a quiet line, with the same react bar (smile or long-press) and pills as a message. No reply, edit or delete. Taco lines ("Kruno +3 for hosting Taco night", "Amanda reached level 4") use it too; the level one gets a badge. */
function SystemLine({ message }) {
  const live = canReact() && Boolean(message.id);
  const barOpen = chatReactFor.value === message.id;
  return (
    <div
      class="chat-sys-row"
      data-id={message.id}
      onPointerDown={live ? (event) => A.rowDown(event, message, false) : undefined}
      onPointerMove={live ? (event) => A.rowMove(event) : undefined}
      onPointerUp={live ? () => A.rowUp() : undefined}
      onPointerCancel={live ? () => A.rowCancel() : undefined}
      onContextMenu={live ? (event) => A.rowMenu(event) : undefined}
    >
      <p class="chat-system">
        <span>{message.text}</span>
        {live ? (
          <button
            class="chat-react-btn"
            type="button"
            aria-label={REACT_LABEL}
            aria-expanded={barOpen ? "true" : "false"}
            onClick={() => A.openReactionBar(message)}
          >☺</button>
        ) : null}
        <time>{messageWhen(message.at)}</time>
      </p>
      {live && barOpen ? <ReactionBar message={message} replyable={false} /> : null}
      <ReactionPills message={message} live={live} />
    </div>
  );
}

/** Message text with each @Name of someone in the chat in their colour, and http(s) links. Yours is a little stronger. */
function MessageText({ text }) {
  const { thread } = chatThread.value;
  const colors = new Map();
  for (const message of thread?.messages || []) if (message.color && message.name) colors.set(message.name.toLowerCase(), message.color);
  for (const person of thread?.participants || []) colors.set(person.name.toLowerCase(), person.color);
  colors.set(GOBLIN.name.toLowerCase(), GOBLIN.color);
  colors.set(SPONTI.name.toLowerCase(), SPONTI.color);
  const hits = findMentions(text, [...colors.keys()]);
  const pieces = messageParts(text, hits);
  if (pieces.length === 1 && pieces[0].type === "text") return <p>{text}</p>;
  const me = chatMeName.value.trim().toLowerCase();
  // Text nodes and <a> children only: the message is never parsed as HTML.
  return (
    <p>
      {pieces.map((piece) => {
        if (piece.type === "link") {
          return (
            <a
              href={piece.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => {
                event.stopPropagation();
                if (A.pressConsumed()) event.preventDefault();
              }}
            >{piece.text}</a>
          );
        }
        if (piece.type === "mention") {
          const key = piece.name.toLowerCase();
          return <span class={key === me ? "mention me" : "mention"} style={`--person:${colors.get(key)}`}>{piece.text}</span>;
        }
        return piece.text;
      })}
    </p>
  );
}

function Quote({ quote }) {
  if (!quote) return null;
  if (quote.deleted) return <p class="chat-quote gone">Original message deleted</p>;
  const who = quote.mine ? "You" : quote.name;
  return (
    <button
      class="chat-quote"
      type="button"
      style={quote.color ? `--quote:${quote.color}` : undefined}
      aria-label={`Reply to ${quote.mine ? "you" : quote.name}: ${quote.text}. Show message`}
      onClick={() => { if (!A.pressConsumed()) A.jumpToMessage(quote.id); }}
    >
      <strong>{who}</strong>
      <span>{quote.text}</span>
    </button>
  );
}

function ReactionBar({ message, replyable, pinnable = false, topicable = false }) {
  const picking = chatPicker.value === message.id;
  const gifOn = replyable && chatGifOn.value;
  return (
    <div class={`react-bar${picking ? " picking" : ""}${gifOn ? " has-gif" : ""}`} role="toolbar" aria-label="React">
      <div class="react-row">
        {REACTIONS.map((emoji) => {
          const mine = (message.reactions || []).some((item) => item.emoji === emoji && item.mine);
          return (
            <button
              key={emoji}
              class={mine ? "react-pick mine" : "react-pick"}
              type="button"
              aria-label={`React ${emoji}`}
              aria-pressed={mine ? "true" : "false"}
              onClick={() => { if (!A.pressConsumed()) void A.reactTo(message.id, emoji); }}
            >{emoji}</button>
          );
        })}
        <button
          class="react-more"
          type="button"
          aria-label="More emoji"
          aria-expanded={picking ? "true" : "false"}
          onClick={() => { if (!A.pressConsumed()) A.togglePicker(message); }}
        >+</button>
        {gifOn ? (
          <button
            class="react-gif"
            type="button"
            aria-label="React with a GIF"
            onClick={() => { if (!A.pressConsumed()) A.openGif(message); }}
          >GIF</button>
        ) : null}
      </div>
      {picking ? <div class="react-picker" data-id={message.id} ref={mountPicker} /> : null}
      <div class="react-actions">
        {replyable ? (
          <button
            class="react-reply"
            type="button"
            onMouseDown={keepFocus}
            onClick={() => { if (!A.pressConsumed()) A.startReply(message); }}
          >Reply</button>
        ) : null}
        {pinnable ? (
          <button
            class="react-pin"
            type="button"
            onMouseDown={keepFocus}
            onClick={() => { if (!A.pressConsumed()) void A.togglePin(message); }}
          >{(chatThread.value.thread?.pins || []).includes(message.id) ? UNPIN_LABEL : PIN_LABEL}</button>
        ) : null}
        {topicable ? (
          <button
            class="react-topic"
            type="button"
            onMouseDown={keepFocus}
            onClick={() => { if (!A.pressConsumed()) A.openTopicSheet(message); }}
          >{TOPIC_COPY.startTopic}</button>
        ) : null}
        {message.photo ? null : (
          <button
            class="react-copy"
            type="button"
            onMouseDown={keepFocus}
            onClick={() => { if (!A.pressConsumed()) A.copyMessage(message); }}
          >Copy</button>
        )}
      </div>
    </div>
  );
}

/** Fills the picker box with the lazy-loaded <emoji-picker>. A fixed function, so a repaint does not run it again. */
function mountPicker(node) {
  if (!node) return;
  void A.buildPicker(node.dataset.id).then((picker) => {
    if (picker && node.isConnected) node.append(picker);
  });
}

function ReactionPills({ message, live }) {
  const list = message.reactions || [];
  if (!list.length) return null;
  const pick = chatWho.value;
  // Reactions are edited in place, so follow every thread sync too, not just a change of props.
  void chatThread.value;
  const who = pick && pick.id === message.id ? list.find((item) => item.emoji === pick.emoji) : null;
  return (
    <div class="chat-reacts">
      {list.map((item) => (
        <button
          key={item.emoji}
          class={item.mine ? "react-pill mine" : "react-pill"}
          type="button"
          data-emoji={item.emoji}
          title={item.names.join(", ")}
          aria-label={`${item.emoji} ${item.count}: ${item.names.join(", ")}`}
          aria-pressed={item.mine ? "true" : "false"}
          disabled={!live}
          onClick={() => { if (!A.pressConsumed()) void A.reactTo(message.id, item.emoji); }}
        >
          <span class="react-emoji">{item.emoji}</span>
          <span class="react-count">{String(item.count)}</span>
        </button>
      ))}
      {who ? <span class="react-who">{who.names.join(", ")}</span> : null}
    </div>
  );
}

function MessageRow({ message }) {
  const accent = message.color || "";
  const live = canReact() && !message.goblin && !message.sponti;
  const replyable = canReply() && !message.goblin && !message.sponti;
  const barOpen = chatReactFor.value === message.id;
  const editing = chatEdit.value?.id === message.id;
  const kind = chatThread.value.thread?.kind;
  // Only this row reads its swipe signal, so a drag repaints one row.
  const swipe = swipeSignal(message.id).value;
  let cls = message.mine ? "chat-msg mine" : message.goblin ? "chat-msg goblin" : message.sponti ? "chat-msg sponti" : "chat-msg";
  if (swipe) cls += swipe.ready ? " swiping swipe-ready" : " swiping";
  if (chatFlash.value === message.id) cls += " flash";
  const style = [accent ? `--person:${accent}` : "", swipe ? `--swipe:${swipe.dx}px` : ""].filter(Boolean).join(";");
  return (
    <article
      class={cls}
      data-color={accent || undefined}
      data-id={message.id}
      style={style || undefined}
      onPointerDown={live ? (event) => A.rowDown(event, message, replyable) : undefined}
      onPointerMove={live ? (event) => A.rowMove(event) : undefined}
      onPointerUp={live ? () => A.rowUp() : undefined}
      onPointerCancel={live ? () => A.rowCancel() : undefined}
      onContextMenu={live ? (event) => A.rowMenu(event) : undefined}
    >
      <header>
        <strong>{message.mine ? "You" : message.goblin ? `👺 ${message.name}` : message.sponti ? `🌮 ${message.name}` : message.name}</strong>
        {live ? (
          <button
            class="chat-react-btn"
            type="button"
            aria-label="React"
            aria-expanded={barOpen ? "true" : "false"}
            onClick={() => A.openReactionBar(message)}
          >☺</button>
        ) : null}
        {replyable ? (
          <button class="chat-reply-btn" type="button" aria-label="Reply" onMouseDown={keepFocus} onClick={() => A.startReply(message)}>
            <Icon name="reply" />
          </button>
        ) : null}
        <time>
          {messageWhen(message.at)}
          {message.editedAt ? <span class="chat-edited">{EDITED_LABEL}</span> : null}
        </time>
      </header>
      <Quote quote={message.replyTo} />
      {editing ? <EditBox /> : message.poll ? <PollBody message={message} live={live} A={A} /> : message.bill ? <BillBody message={message} live={live} A={A} /> : message.photo ? <PhotoBody message={message} /> : message.gif ? <GifBody gif={message.gif} /> : <MessageText text={message.text} />}
      {live && barOpen ? <ReactionBar message={message} replyable={replyable} pinnable={kind !== "topic"} topicable={kind === "circle" && Boolean(message.userId)} /> : null}
      <ReactionPills message={message} live={live} />
      <OwnActions message={message} editing={editing} />
    </article>
  );
}

/** Edit and Delete under your own message. Edit only shows for text you wrote; Delete also shows for a host or admin. */
function OwnActions({ message, editing }) {
  if (editing) return null;
  return (
    <>
      {message.canEdit ? (
        <button class="text-btn chat-edit-btn" type="button" onClick={() => { if (!A.pressConsumed()) A.startEdit(message); }}>{EDIT_LABEL}</button>
      ) : null}
      {message.canDelete ? (
        <button class="text-btn chat-delete" type="button" onClick={() => { if (!A.pressConsumed()) A.confirmDelete(message); }}>Delete</button>
      ) : null}
    </>
  );
}

/** The draft of an edit is the textarea's value, set once when it mounts. */
function bindEdit(node) {
  if (node) node.value = chatEdit.peek()?.text ?? "";
}

/** Edit in place: same look as the composer, Save or Cancel (Enter saves, Escape cancels). */
function EditBox() {
  return (
    <form class="chat-edit-form" onSubmit={(event) => A.saveEdit(event)}>
      <textarea
        class="sheet-control chat-edit-input"
        rows="2"
        maxlength="1000"
        aria-label={EDIT_FIELD_LABEL}
        autocomplete="off"
        enterkeyhint="done"
        ref={bindEdit}
        onKeyDown={(event) => A.onEditKey(event)}
      />
      <div class="chat-edit-actions">
        <button class="text-btn" type="button" onClick={() => A.cancelEdit()}>{EDIT_CANCEL}</button>
        <button class="btn chat-edit-save" type="submit">{EDIT_SAVE}</button>
      </div>
    </form>
  );
}

/** The draft is the textarea's value, not child text. It is set when the box mounts and by chat.js after that. */
function bindInput(node) {
  if (node) node.value = chatDraft.peek();
}

function Composer() {
  const kind = chatThread.value.thread?.kind ?? A.target()?.kind;
  const eventChat = kind === "social" || kind === "plan";
  const textOnly = kind === "topic";
  return (
    <form class="chat-compose" onSubmit={(event) => A.send(event)}>
      <ReplyPreview />
      <PhotoPreview />
      <input
        id="chat-photo-file"
        class="visually-hidden"
        type="file"
        accept="image/*"
        tabindex="-1"
        aria-hidden="true"
        onChange={(event) => { void A.onPhotoPicked(event); }}
      />
      <textarea
        id="chat-input"
        class="sheet-control"
        rows="1"
        maxlength="1000"
        placeholder="Message"
        autocomplete="off"
        enterkeyhint="send"
        aria-autocomplete="list"
        aria-controls="mention-list"
        ref={bindInput}
        onInput={(event) => A.onInput(event)}
        onKeyDown={(event) => A.onKey(event)}
        onPaste={(event) => { void A.onPaste(event); }}
        onBlur={(event) => A.onBlur(event)}
      />
      <div class="chat-compose-actions">
        {chatGifOn.value ? (
          <button class="chat-gif-btn" type="button" aria-label="Choose a GIF" onMouseDown={keepFocus} onClick={() => A.openGif(null)}>GIF</button>
        ) : null}
        {textOnly ? null : (
          <button class="chat-photo-btn" type="button" aria-label={PHOTO_PICK_LABEL} onMouseDown={keepFocus} onClick={() => A.pickPhoto()}>
            <Icon name="photo" />
          </button>
        )}
        {kind === "circle" ? <NewTopicButton A={A} /> : null}
        {eventChat ? (
          <button class="chat-poll-btn" type="button" aria-label={POLL_START_LABEL} onMouseDown={keepFocus} onClick={() => A.openPoll()}>
            <Icon name="poll" />
          </button>
        ) : null}
        {eventChat && (chatThread.value.thread?.going || []).includes(chatMeId.value) ? (
          <button class="chat-bill-btn" type="button" aria-label={BILL_START_LABEL} onMouseDown={keepFocus} onClick={() => A.openBill()}>
            <Icon name="bill" />
          </button>
        ) : null}
        <button class="btn chat-send" type="submit">Send</button>
      </div>
      <MentionList />
    </form>
  );
}

/** The staged photo above the input: a small thumbnail, a line saying what happens next, and an X. */
function PhotoPreview() {
  const photo = chatPhoto.value;
  if (!photo) return null;
  const note = photo.message || (photo.sending ? PHOTO_SENDING : PHOTO_STAGED);
  return (
    <div class="photo-preview" data-state={photo.sending ? "sending" : photo.busy ? "busy" : "ready"}>
      {photo.url ? <img src={photo.url} alt={PHOTO_COPY.previewAlt} width="44" height="44" /> : <span class="photo-preview-blank" aria-hidden="true" />}
      <span class="photo-preview-note" role="status">{note}</span>
      <button class="reply-cancel" type="button" aria-label={PHOTO_REMOVE_LABEL} disabled={photo.sending} onMouseDown={keepFocus} onClick={() => A.cancelPhoto()}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** A sent photo: a button around the picture that opens it large. Its box is reserved, so the log does not jump as it loads. */
function PhotoBody({ message }) {
  const src = chatPhotoSignal(message.id).value;
  const alt = PHOTO_COPY.alt(message.mine ? "you" : message.name);
  if (src === undefined) return <div class="chat-photo loading" role="img" aria-label={PHOTO_LOADING} />;
  if (src === null) return <p class="chat-photo missing">{PHOTO_UNAVAILABLE}</p>;
  return (
    <button class="chat-photo" type="button" aria-label={PHOTO_COPY.open} onClick={() => { if (!A.pressConsumed()) openLightbox(src, alt); }}>
      <img src={src} alt={alt} loading="lazy" decoding="async" draggable="false" onLoad={() => A.photoLoaded()} />
    </button>
  );
}

/** A sent GIF: the animated image from Giphy, sized by its stored width and height so the log does not jump as it loads. */
function GifBody({ gif }) {
  const label = gif.title ? `GIF: ${gif.title}` : "GIF";
  return (
    <div class="chat-gif">
      <img
        src={gif.url}
        width={gif.width}
        height={gif.height}
        alt={label}
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
      />
    </div>
  );
}

/** The GIF sheet: trending, or a search. Picking one sends it, as a reply when it was opened from a message's reaction bar. */
function GifSheet() {
  const gif = chatGif.value;
  if (!gif) return null;
  const reply = gif.reply;
  return (
    <>
      <button class="scrim gif-scrim" type="button" aria-label="Close GIFs" onClick={() => A.closeGif()} />
      <div class="sheet gif-sheet" role="dialog" aria-modal="true" aria-label="GIFs">
        <div class="sheet-head">
          <div class="grabber" />
          <div class="sheet-intro gif-intro">
            <h2>GIFs</h2>
            <button class="text-btn gif-close" type="button" onClick={() => A.closeGif()}>Close</button>
            {reply ? <p class="help">Replying to {reply.mine ? "yourself" : reply.name}</p> : null}
          </div>
          <input
            id="gif-query"
            class="sheet-control gif-query"
            type="search"
            enterkeyhint="search"
            autocomplete="off"
            placeholder="Search GIFs"
            aria-label="Search GIFs"
            maxlength="50"
            value={gif.query}
            onInput={(event) => A.searchGifs(event.target.value)}
          />
        </div>
        <div class="sheet-scroll gif-scroll">
          <GifResults gif={gif} />
        </div>
        <div class="sheet-dock gif-credit">
          <a href="https://giphy.com" target="_blank" rel="noopener noreferrer">Powered by GIPHY</a>
        </div>
      </div>
    </>
  );
}

function GifResults({ gif }) {
  if (gif.status === "loading" && !gif.gifs.length) return <p class="help gif-note" role="status">Loading GIFs…</p>;
  if (gif.status === "error") {
    return (
      <p class="help gif-note" role="status">
        {gif.message || "GIFs are unavailable right now."}{" "}
        <button class="text-btn" type="button" onClick={() => A.retryGifs()}>Try again</button>
      </p>
    );
  }
  if (!gif.gifs.length) return <p class="help gif-note" role="status">No GIFs found. Try another search.</p>;
  return (
    <ul class="gif-grid" aria-label={gif.query ? `Results for ${gif.query}` : "Trending GIFs"}>
      {gif.gifs.map((item) => (
        <li key={item.id}>
          <button class="gif-pick" type="button" aria-label={item.title ? `Send GIF: ${item.title}` : "Send GIF"} onClick={() => { void A.pickGif(item); }}>
            <img src={item.preview} alt="" width={item.width} height={item.height} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function ReplyPreview() {
  const reply = chatReplyTo.value;
  if (!reply) return null;
  return (
    <div class="reply-preview" style={reply.color ? `--person:${reply.color}` : undefined}>
      <div class="reply-preview-copy">
        <strong>{reply.mine ? "You" : reply.name}</strong>
        <span>{reply.text}</span>
      </div>
      <button class="reply-cancel" type="button" aria-label="Cancel reply" onMouseDown={keepFocus} onClick={() => A.cancelReply()}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Typing only repaints this list, so the composer is never rebuilt under the keyboard. */
function MentionList() {
  const pick = chatMention.value;
  const people = mentionChoices();
  if (!pick || !people.length) return null;
  const index = Math.min(pick.index, people.length - 1);
  return (
    <ul class="mention-list" id="mention-list" role="listbox" aria-label="Mention someone">
      {people.map((person, i) => (
        <li
          key={person.id}
          class={i === index ? "mention-option active" : "mention-option"}
          role="option"
          aria-selected={i === index ? "true" : "false"}
          style={`--person:${person.color}`}
          onMouseDown={keepFocus}
          onClick={() => A.chooseMention(person)}
        >
          {person.id === GOBLIN.id
            ? <span class="goblin-face" aria-hidden="true">👺</span>
            : person.id === SPONTI.id
              ? <span class="goblin-face" aria-hidden="true">🌮</span>
              : <span class="mention-dot" aria-hidden="true" />}
          <span>{person.name}</span>
        </li>
      ))}
    </ul>
  );
}
