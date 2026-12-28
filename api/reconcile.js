"use strict";

const crypto = require("node:crypto");
const { createBookingEvent } = require("./_lib/google-calendar");
const { HttpError } = require("./_lib/errors");
const { send, requireMethod, handleError } = require("./_lib/http");
const { findRecoveryBookings, updateBooking } = require("./_lib/supabase");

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
    const pending = await findRecoveryBookings();
    let synced = 0;
    let failed = 0;
    for (const booking of pending) {
      try {
        const eventId = await createBookingEvent(booking);
        await updateBooking(booking.id, {
          status: "confirmed",
          google_event_id: eventId,
          sync_error: null,
          sync_attempts: booking.sync_attempts + 1,
        });
        synced += 1;
      } catch {
        try {
          await updateBooking(booking.id, {
            status: "sync_failed",
            sync_error: "calendar_sync_failed",
            sync_attempts: booking.sync_attempts + 1,
          });
        } catch {
          console.error("Aggiornamento recupero prenotazione non riuscito:", booking.id);
        }
        failed += 1;
      }
    }
    send(res, 200, { processed: pending.length, synced, failed });
  } catch (error) {
    handleError(res, error);
  }
};
