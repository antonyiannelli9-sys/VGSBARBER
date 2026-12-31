"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const vm = require("node:vm");
const config = require("../config/booking");
const servicesApi = require("../api/services");
const {
  addDays,
  isSlotAvailable,
  isValidDate,
  slotsForDate,
  zonedDateTimeToIso,
} = require("../api/_lib/schedule");

function nextMonday() {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  const daysUntilMonday = (8 - date.getUTCDay()) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + daysUntilMonday);
  return date.toISOString().slice(0, 10);
}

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

test("service IDs, names, prices, timezone and 60-minute durations remain configured", () => {
  assert.equal(config.timezone, "Europe/Rome");
  assert.deepEqual(config.services.map(({ id, name, priceCents }) => [id, name, priceCents]), [
    ["taglio-uomo", "Taglio uomo", 1300],
    ["taglio-shampoo", "Taglio + shampoo", 1500],
    ["barba", "Barba", 800],
    ["taglio-barba", "Taglio + barba", 1800],
    ["shampoo", "Shampoo", 500],
    ["taglio-bimbo", "Taglio bimbo (0-10 anni)", 1000],
    ["taglio-barba-shampoo", "Taglio + barba + shampoo", 2000],
  ]);
  assert.ok(config.services.every(({ durationMinutes }) => durationMinutes === 60));
});

test("services API publishes the same ordered names and prices as the configured catalog", () => {
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  servicesApi({ method: "GET" }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(
    response.body.services.map(({ id, name, priceCents }) => [id, name, priceCents]),
    config.services.map(({ id, name, priceCents }) => [id, name, priceCents]),
  );
});

test("opening sessions and allowed start times match every requested weekday", () => {
  const weekdayHours = [
    { open: "09:30", close: "13:00", breaks: [] },
    { open: "14:30", close: "19:00", breaks: [] },
  ];
  assert.deepEqual(config.openingHours, {
    1: weekdayHours,
    2: weekdayHours,
    3: [],
    4: weekdayHours,
    5: weekdayHours,
    6: [{ open: "09:00", close: "18:30", breaks: [] }],
    7: [],
  });
  assert.deepEqual(config.slotTimesByWeekday, {
    1: ["10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"],
    2: ["10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"],
    3: [],
    4: ["10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"],
    5: ["10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"],
    6: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"],
    7: [],
  });
});

test("availability has exactly the allowed slots, and Wednesday/Sunday stay closed", () => {
  const monday = nextMonday();
  const dates = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const weekdayTimes = ["10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"];
  const saturdayTimes = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"];

  for (const day of [0, 1, 3, 4]) {
    const slots = slotsForDate(dates[day], config.services[0], config);
    assert.deepEqual(slots.map(({ time }) => time), weekdayTimes);
    for (const service of config.services) {
      assert.deepEqual(slotsForDate(dates[day], service, config).map(({ time }) => time), weekdayTimes);
    }
  }
  for (const day of [2, 6]) assert.deepEqual(slotsForDate(dates[day], config.services[0], config), []);
  assert.deepEqual(slotsForDate(dates[5], config.services[0], config).map(({ time }) => time), saturdayTimes);
});

test("every appointment lasts one hour and finishes by the applicable closing time", () => {
  const monday = nextMonday();
  for (let day = 0; day < 6; day += 1) {
    const date = addDays(monday, day);
    for (const slot of slotsForDate(date, config.services[0], config)) {
      assert.equal(Date.parse(slot.endAt) - Date.parse(slot.startAt), 60 * 60 * 1000);
      const startMinute = Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3));
      const closingMinute = day === 5 ? 18 * 60 + 30 : slot.time < "13:00" ? 13 * 60 : 19 * 60;
      assert.ok(startMinute + 60 <= closingMinute, `${slot.time} ends after closing on ${date}`);
    }
  }
});

test("schedule respects explicit starts, pauses, and exceptional closed dates", () => {
  const monday = nextMonday();
  const closedDate = addDays(monday, 7);
  const schedule = {
    ...config,
    closedDates: [closedDate],
    openingHours: {
      ...config.openingHours,
      1: [{ open: "09:00", close: "12:00", breaks: [{ start: "10:00", end: "10:30" }] }],
    },
    slotTimesByWeekday: {
      ...config.slotTimesByWeekday,
      1: ["09:00", "09:15", "09:30", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45"],
    },
  };
  const service = { durationMinutes: 30 };
  const slots = slotsForDate(monday, service, schedule);
  assert.deepEqual(slots.map(({ time }) => time), ["09:00", "09:15", "09:30", "10:30", "10:45", "11:00", "11:15", "11:30"]);
  assert.deepEqual(slotsForDate(closedDate, service, schedule), []);
});

test("busy intervals exclude overlapping slots but allow adjacent appointments", () => {
  const monday = nextMonday();
  const slot = slotsForDate(monday, config.services[0], config).find(({ time }) => time === "10:00");
  const start = Date.parse(slot.startAt);
  const end = Date.parse(slot.endAt);
  const overlap = {
    start: new Date(start + 30 * 60_000).toISOString(),
    end: new Date(end + 30 * 60_000).toISOString(),
  };
  const adjacent = { start: new Date(end).toISOString(), end: new Date(end + 60 * 60_000).toISOString() };

  assert.equal(isSlotAvailable(slot, [overlap]), false);
  assert.equal(isSlotAvailable(slot, [adjacent]), true);
});

test("browser frontend uses the backend endpoints and exact booking request contract", async () => {
  class Element {
    constructor(tag = "div") {
      this.tagName = tag;
      this.children = [];
      this.value = "";
      this.hidden = false;
      this.disabled = false;
      this.dataset = {};
      this.style = {};
      this.attributes = {};
      this.scrollIntoViewCalls = 0;
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = [...items]; }
    add(item) { this.children.push(item); }
    querySelectorAll(tag) { return this.children.filter((item) => item.tagName === tag); }
    reportValidity() { return true; }
    scrollIntoView() { this.scrollIntoViewCalls += 1; }
  }

  const ids = [
    "burger", "srv", "price", "service-summary", "data", "times", "book", "msg", "booking-confirmation",
    "confirmation-details", "first-name", "last-name", "tel", "email", "website", "site",
    "admin", "admin-services", "menu", "prenota",
  ];
  const elements = new Map(ids.map((id) => [id, new Element()]));
  const monday = nextMonday();
  const slot = slotsForDate(monday, config.services[0], config)[0];
  elements.get("data").value = monday;
  elements.get("first-name").value = "Marco";
  elements.get("last-name").value = "Rossi";
  elements.get("tel").value = "3401234567";
  elements.get("email").value = "marco@example.test";
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url, options });
    let result;
    if (url === "/api/services") {
      result = { currency: "EUR", maxAdvanceDays: config.maxAdvanceDays, services: config.services };
    } else if (url.startsWith("/api/availability?")) {
      result = { slots: [slot] };
    } else if (url === "/api/bookings") {
      result = { confirmed: true, booking: { startAt: slot.startAt, serviceName: config.services[0].name } };
    } else {
      throw new Error(`Unexpected frontend API request: ${url}`);
    }
    return { ok: true, json: async () => result };
  };
  const context = {
    document: {
      getElementById: (id) => elements.get(id),
      createElement: (tag) => new Element(tag),
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { addEventListener() {} },
    location: { hash: "" },
    scrollTo() {},
    crypto,
    fetch,
    Option: class Option {
      constructor(text, value) { this.textContent = text; this.value = value; }
    },
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  const source = fs.readFileSync(require.resolve("../booking.js"), "utf8");
  vm.runInNewContext(source, context);

  for (let attempt = 0; attempt < 20 && !elements.get("srv").children.length; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(calls[0].url, "/api/services");
  assert.equal(elements.get("price").children.length, 7);
  assert.equal(elements.get("admin-services").children.length, 7);
  assert.deepEqual(
    elements.get("price").children.map((card) => card.children.at(-2).textContent),
    config.services.map(({ name }) => name),
  );
  assert.deepEqual(
    elements.get("admin-services").children.map((item) => item.children[1].textContent),
    config.services.map(({ priceCents }) =>
      new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(priceCents / 100)),
  );
  await elements.get("price").children[0].onclick();
  assert.equal(elements.get("srv").value, config.services[0].id);
  assert.equal(elements.get("prenota").scrollIntoViewCalls, 1);
  assert.match(calls[1].url, /^\/api\/availability\?/);
  elements.get("times").children[0].onclick();
  await elements.get("book").onclick();

  const request = calls.find(({ url }) => url === "/api/bookings");
  const body = JSON.parse(request.options.body);
  assert.deepEqual(Object.keys(body).sort(), [
    "date", "email", "firstName", "idempotencyKey", "lastName", "phone", "serviceId", "startAt", "website",
  ]);
  assert.equal(body.serviceId, config.services[0].id);
  assert.equal(body.date, monday);
  assert.equal(body.startAt, slot.startAt);
  assert.match(body.idempotencyKey, /^[0-9a-f-]{36}$/i);
  assert.equal(body.firstName, "Marco");
  assert.equal(body.lastName, "Rossi");
  assert.equal(body.phone, "3401234567");
  assert.equal(body.email, "marco@example.test");
});

test("Google event diagnostic is read-only, authorized, and returns only the approved fields", async () => {
  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const env = {
    CRON_SECRET: process.env.CRON_SECRET,
    GOOGLE_SERVICE_ACCOUNT_EMAIL: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    GOOGLE_PRIVATE_KEY: process.env.GOOGLE_PRIVATE_KEY,
    GOOGLE_CALENDAR_ID: process.env.GOOGLE_CALENDAR_ID,
  };
  process.env.CRON_SECRET = "test-cron-secret";
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "service-account@example.test";
  process.env.GOOGLE_PRIVATE_KEY = privateKey;
  process.env.GOOGLE_CALENDAR_ID = "v.galoppante@gmail.com";

  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === "https://oauth2.googleapis.com/token") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "test-access-token", expires_in: 3600 }),
      };
    }
    if (url === "https://www.googleapis.com/calendar/v3/calendars/v.galoppante%40gmail.com/events/12830edc23eb496f91010591721ef1cf") {
      if (requests.filter(({ url: requestUrl }) => requestUrl.includes("googleapis.com/calendar/v3/")).length === 1) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            id: "12830edc23eb496f91010591721ef1cf",
            htmlLink: "https://calendar.google.com/event?eid=test",
            summary: "Taglio uomo - Cliente",
            start: { dateTime: "2026-12-31T10:00:00+01:00" },
            end: { dateTime: "2026-12-31T11:00:00+01:00" },
            extendedProperties: { private: { bookingId: "booking-uuid", hidden: "not returned" } },
            description: "not returned",
          }),
        };
      }
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: { status: "NOT_FOUND" } }),
      };
    }
    throw new Error("Unexpected request");
  };

  try {
    const handler = require("../api/_diagnostics/google-event");
    const invoke = async (method, authorization) => {
      const response = {
        headers: {},
        setHeader(name, value) { this.headers[name] = value; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
      };
      await handler({ method, headers: { authorization } }, response);
      return response;
    };

    const unauthorized = await invoke("GET", "Bearer wrong-secret");
    assert.equal(unauthorized.statusCode, 401);
    assert.equal(requests.length, 0);

    const wrongMethod = await invoke("POST", "Bearer test-cron-secret");
    assert.equal(wrongMethod.statusCode, 405);
    assert.equal(requests.length, 0);

    const found = await invoke("GET", "Bearer test-cron-secret");
    assert.equal(found.statusCode, 200);
    assert.deepEqual(found.body, {
      status: 200,
      id: "12830edc23eb496f91010591721ef1cf",
      htmlLink: "https://calendar.google.com/event?eid=test",
      summary: "Taglio uomo - Cliente",
      start: { dateTime: "2026-12-31T10:00:00+01:00" },
      end: { dateTime: "2026-12-31T11:00:00+01:00" },
      extendedProperties: { private: { bookingId: "booking-uuid" } },
    });
    const eventRequests = requests.filter(({ url }) => url.includes("googleapis.com/calendar/v3/"));
    assert.equal(eventRequests.length, 1);
    assert.equal(eventRequests[0].options.method, "GET");
    assert.equal(eventRequests[0].options.headers.Authorization, "Bearer test-access-token");

    const missing = await invoke("GET", "Bearer test-cron-secret");
    assert.equal(missing.statusCode, 404);
    assert.deepEqual(missing.body, { status: 404, message: "Evento non trovato." });
    assert.equal(requests.filter(({ url }) => url.includes("googleapis.com/calendar/v3/")).length, 2);
  } finally {
    global.fetch = originalFetch;
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
