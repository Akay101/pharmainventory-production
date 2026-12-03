// Contact weeks: Monday 00:00 to Sunday 24:00, India time. A week is named by
// its Monday ("2026-11-30"), so a new one starts by itself and old ones stay.
const IST_MS = 5.5 * 3600e3;
const DAY = 864e5;

const istDay = (d = new Date()) => new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);
function weekOf(d = new Date()) {
  const day = new Date(`${istDay(d)}T00:00:00Z`);
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * DAY).toISOString().slice(0, 10);
}
const shiftWeek = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 7 * DAY).toISOString().slice(0, 10);
const isWeekKey = (k) => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) && !Number.isNaN(Date.parse(k)) && weekOf(`${k}T12:00:00Z`) === k;
// Real moments a week starts and ends
const weekStart = (key) => new Date(Date.parse(`${key}T00:00:00Z`) - IST_MS);
const weekEnd = (key) => weekStart(shiftWeek(key, 1));

module.exports = { IST_MS, DAY, istDay, weekOf, shiftWeek, isWeekKey, weekStart, weekEnd };
