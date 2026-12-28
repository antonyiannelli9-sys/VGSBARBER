"use strict";

const { HttpError } = require("./errors");

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isValidDate(value) {
  if (typeof value !== "string" || !datePattern.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addDays(date, amount) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + amount);
  return result.toISOString().slice(0, 10);
}

function weekday(date) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function minutesOfDay(value) {
  if (typeof value !== "string" || !timePattern.test(value)) {
    throw new HttpError(500, "invalid_schedule", "La configurazione degli orari non è valida.");
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function zonedDateTimeToIso(date, time, timezone) {
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  const desired = Date.UTC(year, month - 1, day, hours, minutes);
  let instant = desired;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(instant));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const renderedAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
    );
    const next = desired - (renderedAsUtc - instant);
    if (next === instant) break;
    instant = next;
  }

  const result = new Date(instant);
  const rendered = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(result);
  const values = Object.fromEntries(rendered.map(({ type, value }) => [type, value]));
  if (
    Number(values.year) !== year ||
    Number(values.month) !== month ||
    Number(values.day) !== day ||
    Number(values.hour) !== hours ||
    Number(values.minute) !== minutes
  ) {
    return null;
  }
  return result.toISOString();
}

function getService(services, id) {
  return services.find((service) => service.id === id);
}

function serviceIsBookable(service) {
  return service && Number.isInteger(service.durationMinutes) && service.durationMinutes > 0;
}

function hasOpeningHours(openingHours) {
  return Object.values(openingHours).some((periods) => Array.isArray(periods) && periods.length > 0);
}

function slotsForDate(date, service, config) {
  if (config.closedDates.includes(date)) return [];
  const day = weekday(date);
  const periods = config.openingHours[day] || [];
  const allowedTimes = config.slotTimesByWeekday?.[day];
  if (!Array.isArray(allowedTimes) ||
      new Set(allowedTimes).size !== allowedTimes.length) {
    throw new HttpError(500, "invalid_schedule", "Gli orari prenotabili non sono configurati correttamente.");
  }
  const results = [];

  for (const period of periods) {
    const opening = minutesOfDay(period.open);
    const closing = minutesOfDay(period.close);
    if (closing <= opening) {
      throw new HttpError(500, "invalid_schedule", "La configurazione degli orari non è valida.");
    }
    const breaks = (period.breaks || []).map((pause) => ({
      start: minutesOfDay(pause.start),
      end: minutesOfDay(pause.end),
    }));
    if (breaks.some((pause) => pause.end <= pause.start || pause.start < opening || pause.end > closing)) {
      throw new HttpError(500, "invalid_schedule", "La configurazione delle pause non è valida.");
    }

    for (const time of allowedTimes) {
      const start = minutesOfDay(time);
      if (start < opening || start + service.durationMinutes > closing) continue;
      const end = start + service.durationMinutes;
      if (breaks.some((pause) => start < pause.end && end > pause.start)) continue;
      const startTime = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
      const endTime = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
      const startAt = zonedDateTimeToIso(date, startTime, config.timezone);
      const endAt = zonedDateTimeToIso(date, endTime, config.timezone);
      if (startAt && endAt && new Date(startAt) > new Date()) results.push({ startAt, endAt, time: startTime });
    }
  }
  return results;
}

function isSlotAvailable(slot, busyPeriods) {
  return !busyPeriods.some((period) =>
    new Date(slot.startAt) < new Date(period.end) &&
    new Date(slot.endAt) > new Date(period.start));
}

module.exports = {
  addDays,
  getService,
  hasOpeningHours,
  isValidDate,
  isSlotAvailable,
  serviceIsBookable,
  slotsForDate,
  zonedDateTimeToIso,
};
