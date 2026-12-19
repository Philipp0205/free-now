/** Words for proposing a new date for a plan. */
export const PROPOSE_COPY = {
  menu: "Propose new date",
  title: "Propose new date",
  help: "The host picks. You get a note when they decide.",
  time: "Time (optional)",
  note: "Note (optional)",
  notePlaceholder: "Why this day?",
  send: "Send proposal",
  sending: "Sending…",
  sent: "Proposal sent",
  cancel: "Cancel",
  block: "Proposed dates",
  accept: "Accept",
  dismiss: "Dismiss",
  one: "1 new date proposed",
  many: (count) => `${count} new dates proposed`,
  line: (proposal) => `${proposal.name} proposed ${proposal.whenLabel}${proposal.time ? ` · ${proposal.time}` : ""}`,
};
