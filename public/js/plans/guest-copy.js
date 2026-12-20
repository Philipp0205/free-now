export const GUEST_COPY = {
  label: "Bringing guests",
  bubble: (count) => `+${count} ${count === 1 ? "guest" : "guests"}`,
  of: (count, name) => `${count} ${count === 1 ? "guest" : "guests"} of ${name}`,
  coming: (count) => `${count} coming`,
};
