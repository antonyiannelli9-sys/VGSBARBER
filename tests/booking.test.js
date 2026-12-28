"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const config = require("../config/booking");
const {
  addDays,
  isValidDate,
  slotsForDate,
  zonedDateTimeToIso,
} = require("../api/_lib/schedule");

test("validates calendar dates and advances dates without local-time dependence", () => {
  assert.equal(isValidDate("2026-02-28"), true);
  assert.equal(isValidDate("2026-02-30"), false);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("converts Europe/Rome times across daylight-saving transitions", () => {
  assert.equal(zonedDateTimeToIso("2026-01-12", "10:00", "Europe/Rome"), "2026-01-12T09:00:00.000Z");
  assert.equal(zonedDateTimeToIso("2026-07-12", "10:00", "Europe/Rome"), "2026-07-12T08:00:00.000Z");
  assert.equal(zonedDateTimeToIso("2026-03-29", "02:15", "Europe/Rome"), null);
});

test("schedule respects configured duration, pauses, and closed dates", () => {
  const nextMonday = new Date();
  nextMonday.setUTCHours(12, 0, 0, 0);
  nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
  const daysUntilMonday = (8 - nextMonday.getUTCDay()) % 7;
  nextMonday.setUTCDate(nextMonday.getUTCDate() + daysUntilMonday);
  const monday = nextMonday.toISOString().slice(0, 10);
  const closedDate = addDays(monday, 7);
  const schedule = {
    ...config,
    closedDates: [closedDate],
    openingHours: {
      ...config.openingHours,
      1: [{ open: "09:00", close: "12:00", breaks: [{ start: "10:00", end: "10:30" }] }],
    },
  };
  const service = { durationMinutes: 30 };
  const slots = slotsForDate(monday, service, schedule);
  assert.deepEqual(slots.map(({ time }) => time), ["09:00", "09:15", "09:30", "10:30", "10:45", "11:00", "11:15", "11:30"]);
  assert.deepEqual(slotsForDate(closedDate, service, schedule), []);
});
