"use strict";

const crypto = require("node:crypto");
const { getCalendarEvent } = require("../_lib/google-calendar");
const { HttpError } = require("../_lib/errors");
const { send, requireMethod, handleError } = require("../_lib/http");

const EVENT_ID = "12830edc23eb496f91010591721ef1cf";

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  const supplied = req.headers.authorization || "";
  const expected = `Bearer ${secret || ""}`;
  if (!secret || supplied.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

module.exports = async (req, res) => {
  try {
    requireMethod(req, "GET");
    if (!authorized(req)) throw new HttpError(401, "unauthorized", "Non autorizzato.");

    let event;
    try {
      event = await getCalendarEvent(EVENT_ID);
    } catch (error) {
      if (error.status === 404) {
        return send(res, 404, { status: 404, message: "Evento non trovato." });
      }
      throw error;
    }

    return send(res, 200, {
      status: 200,
      id: event?.id ?? null,
      htmlLink: event?.htmlLink ?? null,
      summary: event?.summary ?? null,
      start: event?.start ?? null,
      end: event?.end ?? null,
      extendedProperties: {
        private: {
          bookingId: event?.extendedProperties?.private?.bookingId ?? null,
        },
      },
    });
  } catch (error) {
    handleError(res, error);
  }
};
