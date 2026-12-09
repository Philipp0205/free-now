/** Words for an event that ended in the last 48h and still sits on home. */
export const ENDED_COPY = {
  label: "Ended",
  compactWhen: (when) => (when ? `Ended · ${when}` : "Ended"),
};
