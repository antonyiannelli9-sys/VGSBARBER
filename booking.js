"use strict";

const $ = (id) => document.getElementById(id);
let services = [];
let selectedSlot = null;
let idempotencyKey = crypto.randomUUID();
let messageTimer;

const SERVICE_ICONS = {
  "taglio-uomo": ["forbici"],
  "taglio-shampoo": ["forbici", "shampoo"],
  barba: ["barba"],
  "taglio-barba": ["forbici", "barba"],
  shampoo: ["shampoo"],
  "taglio-bimbo": ["forbici", "bimbo"],
  "taglio-barba-shampoo": ["forbici", "barba", "shampoo"],
};

function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text || "";
  if (className) element.className = className;
  return element;
}

function say(message) {
  $("msg").textContent = message;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { $("msg").textContent = ""; }, 7000);
}

async function api(url, options) {
  const response = await fetch(url, options);
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Risposta del server non valida. Riprova più tardi.");
  }
  if (!response.ok) throw new Error(result.message || "Richiesta non riuscita.");
  return result;
}

function resetRequest() {
  idempotencyKey = crypto.randomUUID();
  $("booking-confirmation").hidden = true;
  $("book").disabled = !selectedSlot;
}

function setServiceSummary(service) {
  const summary = $("service-summary");
  summary.replaceChildren();
  if (!service) {
    summary.textContent = "Seleziona un servizio per visualizzare prezzo e durata.";
    return;
  }
  const price = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" })
    .format(service.priceCents / 100);
  summary.append(node("strong", price));
  summary.append(document.createTextNode(" · "));
  summary.append(node("span", service.durationMinutes
    ? `${service.durationMinutes} minuti`
    : "Durata da configurare"));
  if (service.description) summary.append(node("p", service.description));
}

function renderServices(data) {
  const list = $("price");
  const adminList = $("admin-services");
  const select = $("srv");
  list.replaceChildren();
  adminList.replaceChildren();
  for (const service of data.services) {
    const formattedPrice = new Intl.NumberFormat("it-IT", {
      style: "currency",
      currency: data.currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })
      .format(service.priceCents / 100);
    const card = node("button", "", `price-card${service.id === "taglio-barba-shampoo" ? " price-card--premium" : ""}`);
    card.type = "button";
    card.setAttribute("aria-label", `${service.name}, ${formattedPrice}. Seleziona per prenotare.`);
    const icons = node("span", "", "price-card-icons");
    icons.setAttribute("aria-hidden", "true");
    for (const icon of SERVICE_ICONS[service.id] || []) {
      const iconElement = node("span", "", "price-card-icon");
      iconElement.style.webkitMaskImage = `url("/assets/icona-${icon}.svg")`;
      iconElement.style.maskImage = `url("/assets/icona-${icon}.svg")`;
      icons.append(iconElement);
    }
    card.append(icons);
    if (service.id === "taglio-barba-shampoo") card.append(node("span", "PREMIUM", "price-card-badge"));
    card.append(node("span", service.name, "price-card-name"));
    card.append(node("span", formattedPrice, "price-card-price"));
    card.onclick = async () => {
      $("srv").value = service.id;
      await $("srv").onchange();
      $("prenota").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    list.append(card);
    const adminItem = node("li");
    adminItem.append(node("span", service.name));
    adminItem.append(node("b", formattedPrice));
    adminList.append(adminItem);
    select.add(new Option(service.name, service.id));
  }
}

function selectedService() {
  return services.find((service) => service.id === $("srv").value);
}

async function showTimes() {
  selectedSlot = null;
  $("book").disabled = true;
  const box = $("times");
  box.replaceChildren();
  const service = selectedService();
  const date = $("data").value;
  if (!service || !date) {
    box.append(node("small", "Seleziona servizio e data."));
    return;
  }
  box.append(node("small", "Controllo le disponibilità…"));
  try {
    const query = new URLSearchParams({ date, serviceId: service.id });
    const result = await api(`/api/availability?${query}`);
    if (date !== $("data").value || service.id !== $("srv").value) return;
    box.replaceChildren();
    for (const slot of result.slots) {
      const button = node("button", slot.time, "alt");
      button.type = "button";
      button.onclick = () => {
        box.querySelectorAll("button").forEach((item) => { item.className = "alt"; });
        button.className = "on";
        selectedSlot = slot;
        idempotencyKey = crypto.randomUUID();
        $("book").disabled = false;
      };
      box.append(button);
    }
    if (!result.slots.length) box.append(node("small", "Nessun orario disponibile: scegli un altro giorno."));
  } catch (error) {
    if (date !== $("data").value || service.id !== $("srv").value) return;
    box.replaceChildren(node("small", error.message));
  }
}

function formatBookingDate(isoDate) {
  return new Date(isoDate).toLocaleString("it-IT", {
    timeZone: "Europe/Rome",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function submitBooking() {
  const service = selectedService();
  if (!service || !selectedSlot) {
    say("Seleziona un servizio, una data e un orario.");
    return;
  }
  $("book").disabled = true;
  try {
    const result = await api("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: $("first-name").value.trim(),
        lastName: $("last-name").value.trim(),
        phone: $("tel").value.trim(),
        email: $("email").value.trim(),
        serviceId: service.id,
        date: $("data").value,
        startAt: selectedSlot.startAt,
        idempotencyKey,
        website: $("website").value,
      }),
    });
    if (result.confirmed !== true || !result.booking) {
      throw new Error("Prenotazione non confermata: il calendario non ha completato la sincronizzazione.");
    }
    $("confirmation-details").textContent =
      `${result.booking.serviceName} · ${formatBookingDate(result.booking.startAt)}. Ti aspettiamo!`;
    $("booking-confirmation").hidden = false;
    $("booking-confirmation").scrollIntoView({ behavior: "smooth", block: "nearest" });
    selectedSlot = null;
    await showTimes();
  } catch (error) {
    say(error instanceof TypeError ? "Connessione non riuscita. Controlla la rete e riprova." : error.message);
    $("book").disabled = false;
  }
}

function todayInRome() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function initialize() {
  $("burger").onclick = () => { $("menu").hidden = !$("menu").hidden; };
  $("srv").onchange = async () => {
    resetRequest();
    setServiceSummary(selectedService());
    await showTimes();
  };
  $("data").onchange = async () => {
    resetRequest();
    await showTimes();
  };
  ["first-name", "last-name", "tel", "email"].forEach((id) => {
    $(id).oninput = resetRequest;
  });
  $("book").onclick = async () => {
    if (!$("first-name").reportValidity() || !$("last-name").reportValidity() ||
        !$("tel").reportValidity() || !$("email").reportValidity()) return;
    await submitBooking();
  };

  const today = todayInRome();
  $("data").min = today;

  try {
    const serviceData = await api("/api/services");
    const max = new Date(`${today}T12:00:00Z`);
    max.setUTCDate(max.getUTCDate() + serviceData.maxAdvanceDays);
    $("data").max = max.toISOString().slice(0, 10);
    services = serviceData.services;
    renderServices(serviceData);
  } catch (error) {
    $("times").replaceChildren(node("small", error.message));
    say(error.message);
  }

  const route = () => {
    const hash = location.hash.slice(1);
    const admin = hash === "admin";
    $("site").hidden = admin;
    $("admin").hidden = !admin;
    $("menu").hidden = true;
    if (admin) scrollTo(0, 0);
    else if (hash) $(hash)?.scrollIntoView();
  };
  window.addEventListener("hashchange", route);
  route();
}

initialize();
