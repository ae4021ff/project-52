// Year-round weather expectations from stored climate normals, plus sun
// times computed offline for any date and place (NOAA solar equations).

export function sunTimes(date, lat, lon) {
  const rad = Math.PI / 180;
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const jd = d.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const L0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const C = Math.sin(M * rad) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * t) + Math.sin(3 * M * rad) * 0.000289;
  const sunLong = L0 + C;
  const omega = 125.04 - 1934.136 * t;
  const lambda = sunLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad)) / rad;
  const y = Math.tan(eps * rad / 2) ** 2;
  const eqT = 4 / rad * (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) + 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * y * y * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
  const cosHA = (Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl * rad))) - Math.tan(lat * rad) * Math.tan(decl * rad);
  if (cosHA > 1) return { rise: null, set: null, daylight: 0 };       // polar night
  if (cosHA < -1) return { rise: null, set: null, daylight: 24 };     // midnight sun
  const ha = Math.acos(cosHA) / rad;
  const noonUTC = 720 - 4 * lon - eqT;                 // minutes
  return { riseUTC: noonUTC - 4 * ha, setUTC: noonUTC + 4 * ha, daylight: (8 * ha) / 60 };
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Human advice per month, derived from the numbers rather than hard-coded for one place.
export function monthNotes(n, units) {
  const notes = [];
  if (n.tmin <= -10) notes.push('Hard freezes: pipes, pets and the elderly are at risk in an unheated house.');
  else if (n.frostDays >= 10) notes.push('Frost most nights; plan for heating and protect stored water from freezing.');
  if (n.tmax >= 32) notes.push('Dangerous heat likely; cooling and extra water are the priorities.');
  else if (n.hotDays >= 5) notes.push('Some hot days; watch the elderly and keep water intake up.');
  if (n.snow >= 20) notes.push('Significant snow: roof load, blocked roads, melt water is a resource.');
  if (n.precip >= 120) notes.push('Wet month: good for rain collection, bad for mould and flooding.');
  if (n.precip <= 25) notes.push('Dry month: rain collection is unreliable; ration stored water.');
  if (n.windMax >= 70) notes.push('Strong wind events recorded; secure tarps, generators, loose roofing.');
  if (!notes.length) notes.push('Mild. A good month to rotate stores, test equipment and top up.');
  return notes;
}
