"use strict";

const config = require("../config/booking");
const { send, requireMethod, handleError } = require("./_lib/http");

module.exports = (req, res) => {
  try {
    requireMethod(req, "GET");
    send(res, 200, {
      currency: "EUR",
      maxAdvanceDays: config.maxAdvanceDays,
      services: config.services.map(({ id, name, description, priceCents, durationMinutes }) => ({
        id,
        name,
        description,
        priceCents,
        durationMinutes,
        bookable: Number.isInteger(durationMinutes) && durationMinutes > 0,
      })),
    });
  } catch (error) {
    handleError(res, error);
  }
};
