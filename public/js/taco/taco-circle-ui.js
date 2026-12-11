import { el } from "../lib.js";
import { TACO_COPY } from "./taco-copy.js";

/** "How the circle taco works", built from heat.rules of the circle being viewed. Null when there is no circle heat. */
export function circleTacoSection(me) {
  const rules = me?.circle?.heat?.rules;
  if (!rules) return null;
  const lines = [
    TACO_COPY.circleIntro,
    TACO_COPY.circleFeeds(rules.points),
    TACO_COPY.circleNames(rules.levels.map((level) => level.name)),
    TACO_COPY.circleCools(rules.windowDays),
  ];
  return el("section", { class: "taco-circle" }, [
    el("h3", { text: TACO_COPY.circleHeading }),
    ...lines.map((line) => el("p", { class: "help", text: line })),
  ]);
}
