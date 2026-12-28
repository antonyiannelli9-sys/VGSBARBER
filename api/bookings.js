"use strict";

const crypto = require("node:crypto");
const config = require("../config/booking");
const { busyTimes, calendarConfig, createBookingEvent } = require("./_lib/google-calendar");
const { HttpError } = require("./_lib/errors");
const { send, requireMethod, handleError } = require("./_lib/http");
const {
  addDays,
  getService,
  hasOpeningHours,
  isValidDate,
  serviceIsBookable,
  slotsForDate,
  zonedDateTimeToIso,
} = require("./_lib/schedule");
const {
  checkRateLimit,
  findByIdempotencyKey,
  listBookings,
  reserveBooking,
  updateBooking,
} = require("./_lib/supabase");

function validString(value, min, max) {
  return typeof value === "string" && value.trim().length >= min && value.trim().length <= max;
}

function validateInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "invalid_request", "I dati della prenotazione non sono validi.");
  }
  if (body.website) throw new HttpError(400, "invalid_request", "Richiesta non valida.");
  if (!validString(body.firstName, 2, 60) || !validString(body.lastName, 2, 60)) {
    throw new HttpError(400, "invalid_name", "Inserisci nome e cognome.");
  }
  if (!validString(body.phone, 6, 30) || (body.phone.match(/\d/g) || []).length < 6) {
    throw new HttpError(400, "invalid_phone", "Inserisci un numero di telefono valido.");
  }
  if (body.email !== "" && body.email !== undefined && (
    typeof body.email !== "string" ||
    body.email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)
  )) {
    throw new HttpError(400, "invalid_email", "L’indirizzo email non è valido.");
  }
  if (typeof body.serviceId !== "string" || !isValidDate(body.date) ||
      typeof body.startAt !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.idempotencyKey || "")) {
    throw new HttpError(400, "invalid_request", "Completa tutti i dati richiesti.");
  }
  return {
    firstName: body.firstName.trim(),
    lastName: body.lastName.trim(),
    phone: body.phone.trim(),
    email: (body.email || "").trim() || null,
    serviceId: body.serviceId,
    date: body.date,
    startAt: body.startAt,
    idempotencyKey: body.idempotencyKey,
  };
}

function requestIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  return typeof forwarded === "string" ? forwarded.split(",").pop().trim() : "unknown";
}

async function synchronize(booking) {
  try {
    const eventId = await createBookingEvent(booking);
    return await updateBooking(booking.id, {
      status: "confirmed",
      google_event_id: eventId,
      sync_error: null,
      sync_attempts: booking.sync_attempts + 1,
    });
  } catch (error) {
    try {
      await updateBooking(booking.id, {
        status: "sync_failed",
        sync_error: "calendar_sync_failed",
        sync_attempts: booking.sync_attempts + 1,
      });
    } catch (databaseError) {
      console.error("Aggiornamento sincronizzazione non riuscito:", booking.id);
    }
    throw new HttpError(503, "sync_pending", "La prenotazione è stata registrata ma non ancora sincronizzata. Riprova tra poco; non è confermata.");
  }
}

function matchesRequest(booking, input) {
  return booking.first_name === input.firstName &&
    booking.last_name === input.lastName &&
    booking.phone === input.phone &&
    booking.email === input.email &&
    booking.service_id === input.serviceId &&
    Date.parse(booking.start_at) === Date.parse(input.startAt);
}

async function prepareAndSync(existing, input) {
  if (!matchesRequest(existing, input)) {
    throw new HttpError(409, "idempotency_key_reused", "La richiesta non corrisponde alla prenotazione già inviata.");
  }
  if (existing.status === "confirmed") {
    return { booking: existing, alreadyConfirmed: true };
  }
  if (existing.status !== "pending_sync" && existing.status !== "sync_failed") {
    throw new HttpError(409, "booking_not_recoverable", "Questa prenotazione non può essere ripristinata automaticamente.");
  }
  const booking = await synchronize(existing);
  return { booking, alreadyConfirmed: false };
}

module.exports = async (req, res) => {
  try {
    requireMethod(req, "POST");
    const contentLength = Number(req.headers["content-length"] || 0);
    if (contentLength > 16_384) throw new HttpError(413, "request_too_large", "Richiesta troppo grande.");
    const input = validateInput(req.body);
    calendarConfig();
    if (!hasOpeningHours(config.openingHours)) {
      throw new HttpError(503, "schedule_not_configured", "Gli orari del salone devono ancora essere configurati.");
    }
    const service = getService(config.services, input.serviceId);
    if (!service || !serviceIsBookable(service)) {
      throw new HttpError(400, "invalid_service", "Il servizio selezionato non è disponibile.");
    }

    const ipHash = crypto.createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY)
      .update(requestIp(req))
      .digest("hex");
    if (!await checkRateLimit(ipHash)) {
      throw new HttpError(429, "rate_limited", "Troppe richieste. Attendi qualche minuto e riprova.");
    }
    const current = await findByIdempotencyKey(input.idempotencyKey);
    if (current) {
      const { booking } = await prepareAndSync(current, input);
      return send(res, 200, {
        confirmed: true,
        booking: { id: booking.id, startAt: booking.start_at, endAt: booking.end_at, serviceName: booking.service_name },
      });
    }
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: config.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (input.date < today || input.date > addDays(today, config.maxAdvanceDays)) {
      throw new HttpError(400, "date_out_of_range", "La data scelta non rientra nel periodo prenotabile.");
    }
    const slots = slotsForDate(input.date, service, config);
    const slot = slots.find((candidate) => candidate.startAt === input.startAt);
    if (!slot) throw new HttpError(400, "invalid_time", "L’orario selezionato non è disponibile.");

    const dayStart = zonedDateTimeToIso(input.date, "00:00", config.timezone);
    const dayEnd = zonedDateTimeToIso(addDays(input.date, 1), "00:00", config.timezone);
    const [calendarBusy, bookings] = await Promise.all([
      busyTimes(dayStart, dayEnd),
      listBookings(dayStart, dayEnd),
    ]);
    const isBusy = [
      ...calendarBusy,
      ...bookings.map(({ start_at, end_at }) => ({ start: start_at, end: end_at })),
    ].some((period) =>
      new Date(slot.startAt) < new Date(period.end) && new Date(slot.endAt) > new Date(period.start));
    if (isBusy) throw new HttpError(409, "slot_unavailable", "Questo orario è stato appena occupato. Scegline un altro.");

    const values = {
      idempotency_key: input.idempotencyKey,
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
      email: input.email,
      service_id: service.id,
      service_name: service.name,
      price_cents: service.priceCents,
      duration_minutes: service.durationMinutes,
      start_at: slot.startAt,
      end_at: slot.endAt,
      status: "pending_sync",
    };
    let booking;
    try {
      [booking] = await reserveBooking(values);
    } catch (error) {
      if (error.status === 409 || error.code === "23P01" || error.code === "23505") {
        const duplicate = await findByIdempotencyKey(input.idempotencyKey);
        if (duplicate) {
          const result = await prepareAndSync(duplicate, input);
          return send(res, 200, {
            confirmed: true,
            booking: { id: result.booking.id, startAt: result.booking.start_at, endAt: result.booking.end_at, serviceName: result.booking.service_name },
          });
        }
        throw new HttpError(409, "slot_unavailable", "Questo orario è stato appena occupato. Scegline un altro.");
      }
      throw error;
    }
    if (!booking) throw new Error("Supabase non ha restituito la prenotazione creata.");
    const confirmed = await synchronize(booking);
    send(res, 201, {
      confirmed: true,
      booking: { id: confirmed.id, startAt: confirmed.start_at, endAt: confirmed.end_at, serviceName: confirmed.service_name },
    });
  } catch (error) {
    handleError(res, error);
  }
};
