"use strict";

const crypto = require("node:crypto");
const { HttpError } = require("./errors");

let cachedToken;

function calendarConfig() {
  const { GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, GOOGLE_CALENDAR_ID } = process.env;
  if (!GOOGLE_SERVICE_ACCOUNT_EMAIL || !GOOGLE_PRIVATE_KEY || !GOOGLE_CALENDAR_ID) {
    throw new HttpError(503, "not_configured", "Il calendario del salone non è ancora configurato.");
  }
  return {
    email: GOOGLE_SERVICE_ACCOUNT_EMAIL,
    privateKey: GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    calendarId: GOOGLE_CALENDAR_ID,
  };
}

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

async function accessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const { email, privateKey } = calendarConfig();
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/calendar",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const content = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(content);
  const assertion = `${content}.${signer.sign(privateKey, "base64url")}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) {
    const error = new Error("Autenticazione Google Calendar non riuscita.");
    error.code = "google_auth_failed";
    throw error;
  }
  cachedToken = { value: result.access_token, expiresAt: Date.now() + result.expires_in * 1000 };
  return cachedToken.value;
}

async function calendarRequest(path, options = {}) {
  const { calendarId } = calendarConfig();
  const token = await accessToken();
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path.replace("{calendarId}", encodeURIComponent(calendarId))}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new Error("Risposta Google Calendar non valida.");
  }
  if (!response.ok) {
    const error = new Error("Richiesta Google Calendar non riuscita.");
    error.status = response.status;
    error.code = body && body.error && body.error.status;
    throw error;
  }
  return body;
}

async function busyTimes(start, end) {
  const { calendarId } = calendarConfig();
  const result = await calendarRequest("/freeBusy", {
    method: "POST",
    body: JSON.stringify({
      timeMin: start,
      timeMax: end,
      timeZone: "Europe/Rome",
      items: [{ id: calendarId }],
    }),
  });
  const calendar = result.calendars && result.calendars[calendarId];
  if (!calendar || calendar.errors) throw new Error("Lettura disponibilità Google Calendar non riuscita.");
  return calendar.busy || [];
}

async function getCalendarEvent(eventId) {
  return calendarRequest(`/calendars/{calendarId}/events/${encodeURIComponent(eventId)}`, {
    method: "GET",
  });
}

function eventIdForBooking(bookingId) {
  return bookingId.replace(/-/g, "").toLowerCase();
}

async function createBookingEvent(booking) {
  const { calendarId } = calendarConfig();
  const eventId = eventIdForBooking(booking.id);
  const name = `${booking.first_name} ${booking.last_name}`;
  const payload = {
    id: eventId,
    summary: `${booking.service_name} - ${name}`,
    description: [
      `Cliente: ${name}`,
      `Telefono: ${booking.phone}`,
      `Servizio: ${booking.service_name}`,
    ].join("\n"),
    start: { dateTime: booking.start_at, timeZone: "Europe/Rome" },
    end: { dateTime: booking.end_at, timeZone: "Europe/Rome" },
    extendedProperties: { private: { bookingId: booking.id } },
  };
  try {
    await calendarRequest(`/calendars/{calendarId}/events?sendUpdates=none`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (error.status !== 409) throw error;
    const existing = await calendarRequest(`/calendars/{calendarId}/events/${eventId}`);
    if (existing.extendedProperties?.private?.bookingId !== booking.id) {
      throw new Error("Esiste già un evento Calendar incompatibile.");
    }
  }
  return eventId;
}

module.exports = { busyTimes, calendarConfig, createBookingEvent, getCalendarEvent };
