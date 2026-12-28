// Keep this file as the single source of truth for public services and opening hours.
module.exports = {
  timezone: "Europe/Rome",
  slotIntervalMinutes: 15,
  maxAdvanceDays: 60,
  closedDates: [],
  openingHours: {
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
    7: [],
  },
  services: [
    { id: "taglio-uomo", name: "Taglio uomo", description: "", priceCents: 1300, durationMinutes: null },
    { id: "shampoo", name: "Shampoo", description: "", priceCents: 500, durationMinutes: null },
    { id: "taglio-shampoo", name: "Taglio + shampoo", description: "", priceCents: 1500, durationMinutes: null },
    { id: "barba", name: "Barba", description: "", priceCents: 800, durationMinutes: null },
    { id: "taglio-barba", name: "Taglio + barba", description: "", priceCents: 1800, durationMinutes: null },
    { id: "taglio-barba-shampoo", name: "Taglio + barba + shampoo", description: "", priceCents: 2000, durationMinutes: null },
    { id: "taglio-bimbo", name: "Taglio bimbo (0-10 anni)", description: "", priceCents: 1000, durationMinutes: null },
  ],
};
