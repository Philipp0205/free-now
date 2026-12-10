import type http from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { AppDeps } from "../app.js";
import { sniffImage } from "../app-kit/images.ts";
import { type PlanRow, type UserRow, getPlan } from "../db.js";
import { readAvatarBody } from "../lib/avatar.js";
import {
  EVENT_PHOTO_MAX_BYTES,
  readEventPhoto,
  sweepMomentPhotos,
  writeEventPhoto,
} from "../lib/event-photo.js";
import { HttpError, sendJson } from "../lib/http.js";
import { isoDate } from "../lib/time.js";
import { parseId } from "../lib/validate.js";
import { canViewEventPhoto } from "./event-photo-access.js";
import { addMomentPhoto, liveMomentPhotoIds, momentAttendeeIds, planMomentState, removeMomentPhoto } from "./moment.js";
import { MOMENT_ATTENDEES_ONLY, MOMENT_NOT_YET, MOMENT_OVER } from "./moment-copy.js";
import { isPlanOverOn } from "./over.js";

const UPLOAD_PATH = /^\/api\/plans\/([^/]+)\/moment\/photos$/;
const SERVE_PATH = /^\/api\/plans\/([^/]+)\/moment\/photos\/([^/]+)$/;

/** True for POST /api/plans/:id/moment/photos and GET /api/plans/:id/moment/photos/:photoId. */
export function isMomentPhotoPath(pathname: string): boolean {
  return UPLOAD_PATH.test(pathname) || SERVE_PATH.test(pathname);
}

/** Drops moment photo files whose row is gone. Best effort: the next sweep retries a failure. */
export async function sweepOrphanMomentPhotos(db: DatabaseSync, dir: string): Promise<void> {
  try {
    await sweepMomentPhotos(dir, () => liveMomentPhotoIds(db));
  } catch {
    /* the hourly sweep tries again */
  }
}

/** The plan for a viewer. 404 when it is missing or hidden from the caller. */
function findVisiblePlan(deps: AppDeps, planId: string, me: UserRow): PlanRow {
  const plan = getPlan(deps.db, planId);
  if (!plan || !canViewEventPhoto(deps.db, "plan", plan, me.id)) throw new HttpError(404, "not found");
  return plan;
}

/** The plan for an attendee. 404 when it is hidden from the caller, 403 when they are not In. */
function findPlanForAttendee(deps: AppDeps, planId: string, me: UserRow): PlanRow {
  const plan = findVisiblePlan(deps, planId, me);
  if (!momentAttendeeIds(deps.db, plan).includes(me.id)) throw new HttpError(403, MOMENT_ATTENDEES_ONLY);
  return plan;
}

/** Upload a Taco moment photo, or serve one to anyone who can see the plan. Read before the JSON body parser, like avatars. */
export async function handleMomentPhoto(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: AppDeps,
  method: string,
  pathname: string,
  me: UserRow,
): Promise<void> {
  try {
    const serve = SERVE_PATH.exec(pathname);
    if (serve) {
      if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "method not allowed");
      return await servePhoto(res, deps, method, me, parseId(serve[1]), parseId(serve[2]));
    }
    if (method !== "POST") throw new HttpError(405, "method not allowed");
    await storePhoto(req, res, deps, me, parseId(UPLOAD_PATH.exec(pathname)?.[1] ?? ""));
  } catch (error) {
    req.resume();
    throw error;
  }
}

async function storePhoto(req: http.IncomingMessage, res: http.ServerResponse, deps: AppDeps, me: UserRow, planId: string): Promise<void> {
  const plan = findPlanForAttendee(deps, planId, me);
  const now = deps.now();
  if (isPlanOverOn(plan, now, isoDate(now, deps.config.tz))) throw new HttpError(409, MOMENT_OVER);
  const before = planMomentState(deps.db, plan, now, false);
  if (before === "pending" || before === "none") throw new HttpError(409, MOMENT_NOT_YET);
  const data = await readAvatarBody(req, EVENT_PHOTO_MAX_BYTES);
  if (!data) throw new HttpError(413, "That photo is too big.");
  if (!sniffImage(data)) throw new HttpError(415, "Send a JPEG, PNG or WebP photo.");
  const id = addMomentPhoto(deps.db, plan.id, me.id, now);
  try {
    await writeEventPhoto(deps.config.eventPhotosDir, "moment", id, data);
  } catch (error) {
    removeMomentPhoto(deps.db, id);
    throw error;
  }
  sendJson(res, 201, { id, state: planMomentState(deps.db, plan, now, false) });
}

async function servePhoto(res: http.ServerResponse, deps: AppDeps, method: string, me: UserRow, planId: string, photoId: string): Promise<void> {
  const plan = findVisiblePlan(deps, planId, me);
  const row = deps.db.prepare("SELECT id FROM plan_moment_photos WHERE id = ? AND plan_id = ?").get(photoId, plan.id);
  const file = row ? await readEventPhoto(deps.config.eventPhotosDir, "moment", photoId) : null;
  if (!file) throw new HttpError(404, "not found");
  res.writeHead(200, {
    "content-type": file.mime,
    "content-length": file.data.length,
    "cache-control": "private, max-age=300",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  if (method === "HEAD") res.end();
  else res.end(file.data);
}
