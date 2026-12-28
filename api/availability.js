"use strict";

const config = require("../config/booking");
const { busyTimes } = require("./_lib/google-calendar");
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
const { listBookings } = require("./_lib/supabase");

module.exports = async (req, res) => {
  try {
    requireMethod(req, "GET");
    const { date, serviceId } = req.query;
    if (!isValidDate(date)) throw new HttpError(400, "invalid_date", "Seleziona una data valida.");
    const service = getService(config.services, serviceId);
    if (!service) throw new HttpError(400, "invalid_service", "Il servizio selezionato non è valido.");
    if (!serviceIsBookable(service)) {
      throw new HttpError(503, "service_not_configured", "La durata di questo servizio deve ancora essere configurata.");
    }
    if (!hasOpeningHours(config.openingHours)) {
      throw new HttpError(503, "schedule_not_configured", "Gli orari del salone devono ancora essere configurati.");
    }
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: config.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (date < today || date > addDays(today, config.maxAdvanceDays)) {
      throw new HttpError(400, "date_out_of_range", "La data scelta non rientra nel periodo prenotabile.");
    }
    if (config.closedDates.includes(date)) {
      return send(res, 200, { date, serviceId, slots: [] });
    }
    const dayStart = zonedDateTimeToIso(date, "00:00", config.timezone);
    const dayEnd = zonedDateTimeToIso(addDays(date, 1), "00:00", config.timezone);
    const [calendarBusy, bookings] = await Promise.all([
      busyTimes(dayStart, dayEnd),
      listBookings(dayStart, dayEnd),
    ]);
    const busy = [
      ...calendarBusy,
      ...bookings.map(({ start_at, end_at }) => ({ start: start_at, end: end_at })),
    ];
    const slots = slotsForDate(date, service, config)
      .filter((slot) => !busy.some((period) =>
        new Date(slot.startAt) < new Date(period.end) && new Date(slot.endAt) > new Date(period.start)))
      .map(({ startAt, time }) => ({ startAt, time }));
    send(res, 200, { date, serviceId, slots });
  } catch (error) {
    handleError(res, error);
  }
};
