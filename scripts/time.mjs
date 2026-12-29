/* Clocks. Every league writes its kick-offs in its own time; we keep the moment itself (UTC) and the day in the league's country. */
const parts = {}, fmt = tz => parts[tz] || (parts[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
const shown = (ms, tz) => { const o = {}; for (const p of fmt(tz).formatToParts(ms)) o[p.type] = p.value; return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute) };
/* the moment at which the clocks in tz show this day and time: moment('2027-01-02', '21:00', 'Europe/Madrid') = 20:00 UTC */
export function moment(day, hm, tz) { const want = Date.parse(`${day}T${hm}:00Z`); let x = want; for (let i = 0; i < 2; i++) x += want - shown(x, tz); return x }
export const dayIn = (ms, tz) => new Date(shown(ms, tz)).toISOString().slice(0, 10); // the day it is in tz at that moment
export const base = y => Date.UTC(y, 7, 1); // days and minutes on the site are counted from 1 August of the year in which the season starts
export const minute = (ms, y) => Math.round((ms - base(y)) / 6e4);
