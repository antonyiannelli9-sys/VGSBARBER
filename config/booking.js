// Keep this file as the single source of truth for public services and opening hours.
const weekdayHours = [
  { open: "09:30", close: "13:00", breaks: [] },
  { open: "14:30", close: "19:00", breaks: [] },
];
const weekdaySlots = ["10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"];

module.exports = {
  timezone: "Europe/Rome",
  maxAdvanceDays: 60,
  closedDates: [],
  openingHours: {
    1: weekdayHours,
    2: weekdayHours,
    3: [],
    4: weekdayHours,
    5: weekdayHours,
    6: [{ open: "09:00", close: "18:30", breaks: [] }],
    7: [],
  },
  slotTimesByWeekday: {
    1: weekdaySlots,
    2: weekdaySlots,
    3: [],
    4: weekdaySlots,
    5: weekdaySlots,
    6: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"],
    7: [],
  },
  services: [
    { id: "taglio-uomo", name: "Taglio uomo", description: "", priceCents: 1300, durationMinutes: 60 },
    { id: "taglio-shampoo", name: "Taglio + shampoo", description: "", priceCents: 1500, durationMinutes: 60 },
    { id: "barba", name: "Barba", description: "", priceCents: 800, durationMinutes: 60 },
    { id: "taglio-barba", name: "Taglio + barba", description: "", priceCents: 1800, durationMinutes: 60 },
    { id: "shampoo", name: "Shampoo", description: "", priceCents: 500, durationMinutes: 60 },
    { id: "taglio-bimbo", name: "Taglio bimbo (0-10 anni)", description: "", priceCents: 1000, durationMinutes: 60 },
    { id: "taglio-barba-shampoo", name: "Taglio + barba + shampoo", description: "", priceCents: 2000, durationMinutes: 60 },
  ],
};
