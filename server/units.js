// Unit display helpers driven by Settings (metric/imperial, °C/°F).
export function unitFns(s) {
  const imp = s.units === 'imperial', F = s.temp === 'F';
  const r = (n, d = 0) => Number.isFinite(n) ? n.toFixed(d) : '—';
  return {
    imp, F,
    temp: c => Number.isFinite(c) ? `${r(F ? c * 9 / 5 + 32 : c)}°` : '—',
    tempUnit: F ? '°F' : '°C',
    mm: v => imp ? `${r(v / 25.4, 1)} in` : `${r(v)} mm`,
    cm: v => imp ? `${r(v / 2.54, 1)} in` : `${r(v)} cm`,
    kmh: v => imp ? `${r(v / 1.609)} mph` : `${r(v)} km/h`,
    km: v => imp ? `${r(v / 1.609)} mi` : `${r(v)} km`,
    m: v => imp ? `${r(v * 3.281)} ft` : `${r(v)} m`,
    litres: v => imp ? `${r(v / 3.785, 1)} gal` : `${r(v, 1)} L`,
    kg: v => imp ? `${r(v * 2.205, 1)} lb` : `${r(v, 1)} kg`,
  };
}
