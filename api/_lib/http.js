"use strict";

const { HttpError } = require("./errors");

function send(res, status, body) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json(body);
}

function requireMethod(req, method) {
  if (req.method !== method) {
    throw new HttpError(405, "method_not_allowed", `Metodo non consentito. Usa ${method}.`);
  }
}

function handleError(res, error) {
  if (error instanceof HttpError) {
    return send(res, error.status, { error: error.code, message: error.message });
  }
  console.error("Errore API prenotazioni:", error.code || "internal_error");
  return send(res, 500, { error: "internal_error", message: "Si è verificato un errore. Riprova più tardi." });
}

module.exports = { send, requireMethod, handleError };
