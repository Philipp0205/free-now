import { formAnchors, formArm, formLayers } from "./taco-form-art.js";
import { plainFace } from "./taco-shell.js";
import { FORMS, formIndexForLevel } from "./taco-form.js";

/** A still svg string of the form that belongs to a level, with that level's fillings. No mood classes, no motion. */
export function stillTaco(level, size) {
  const form = FORMS[formIndexForLevel(level)];
  const body = formLayers(form, level) + formArm(form, true) + plainFace(formAnchors(form).face);
  return `<svg class="taco-art taco-form-art" viewBox="0 0 124 124" width="${size}" height="${size}" data-level="${level}" data-form="${form}">${body}</svg>`;
}
