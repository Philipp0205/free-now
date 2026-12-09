/** Push text and error lines for the "when are you free?" poll. */
export const POLL_PUSH_FALLBACK_BODY = "Pick the days that work";

/** "Alex asks when you're free". */
export const pollPushTitle = (name: string): string => `${name} asks when you're free`;

export const POLL_TITLE_TOO_LONG = "Keep the title under 60 characters.";
export const POLL_OPTION_COUNT = "Offer 2 to 6 days.";
export const POLL_OPTION_INVALID = "Each option needs a real date.";
export const POLL_OPTION_PAST = "Pick dates from today on.";
export const POLL_OPTION_DUPLICATE = "Each day and time can only be offered once.";
export const POLL_CLOSED = "That poll is closed.";
export const POLL_ONLY_CREATOR = "Only the person who asked can make it a plan.";
export const POLL_WRONG_CIRCLE = "That poll belongs to another circle.";
export const POLL_BAD_VOTE = "Pick days from this poll.";
