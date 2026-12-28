"use strict";

const { HttpError } = require("./errors");

function credentials() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new HttpError(503, "not_configured", "Il sistema di prenotazione non è ancora configurato.");
  }
  return { url: SUPABASE_URL.replace(/\/+$/, ""), key: SUPABASE_SERVICE_ROLE_KEY };
}

async function request(path, options = {}) {
  const { url, key } = credentials();
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error("Risposta Supabase non valida.");
  }
  if (!response.ok) {
    const error = new Error("Richiesta Supabase non riuscita.");
    error.status = response.status;
    error.code = data && data.code;
    throw error;
  }
  return data;
}

async function listBookings(start, end) {
  const query = new URLSearchParams({
    select: "start_at,end_at",
    start_at: `lt.${end}`,
    end_at: `gt.${start}`,
    status: "in.(pending_sync,sync_failed,confirmed)",
  });
  return request(`bookings?${query}`);
}

async function findByIdempotencyKey(key) {
  const query = new URLSearchParams({ select: "*", idempotency_key: `eq.${key}`, limit: "1" });
  const rows = await request(`bookings?${query}`);
  return rows[0] || null;
}

async function findRecoveryBookings(limit = 25) {
  const query = new URLSearchParams({
    select: "*",
    status: "in.(pending_sync,sync_failed)",
    order: "created_at.asc",
    limit: String(limit),
  });
  return request(`bookings?${query}`);
}

async function updateBooking(id, values) {
  const query = new URLSearchParams({ id: `eq.${id}` });
  const rows = await request(`bookings?${query}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
  if (!rows.length) throw new Error("La prenotazione non è stata aggiornata.");
  return rows[0];
}

async function reserveBooking(values) {
  return request("bookings", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
}

async function checkRateLimit(keyHash) {
  const result = await request("rpc/check_booking_rate_limit", {
    method: "POST",
    body: JSON.stringify({ p_key_hash: keyHash }),
  });
  return result === true;
}

module.exports = {
  checkRateLimit,
  findByIdempotencyKey,
  findRecoveryBookings,
  listBookings,
  reserveBooking,
  updateBooking,
};
