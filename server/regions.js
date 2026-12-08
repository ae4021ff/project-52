// Named regions for whole-area map extracts. Boxes are [west, south, east, north] in degrees,
// padded slightly so borders and border towns are not clipped. Sizes are rough estimates.

export const GROUPS = [
  { name: 'United States', items: [
    ['Alabama', -88.47, 30.22, -84.89, 35.01], ['Alaska (mainland)', -170.5, 51.2, -129.9, 71.5], ['Arizona', -114.82, 31.33, -109.05, 37.0],
    ['Arkansas', -94.62, 33.0, -89.64, 36.5], ['California', -124.41, 32.53, -114.13, 42.01], ['Colorado', -109.06, 36.99, -102.04, 41.0],
    ['Connecticut', -73.73, 40.98, -71.79, 42.05], ['Delaware', -75.79, 38.45, -75.05, 39.84], ['District of Columbia', -77.12, 38.79, -76.91, 39.0],
    ['Florida', -87.63, 24.52, -80.03, 31.0], ['Georgia', -85.61, 30.36, -80.84, 35.0], ['Hawaii', -160.25, 18.91, -154.81, 22.24],
    ['Idaho', -117.24, 41.99, -111.04, 49.0], ['Illinois', -91.51, 36.97, -87.49, 42.51], ['Indiana', -88.1, 37.77, -84.78, 41.76],
    ['Iowa', -96.64, 40.38, -90.14, 43.5], ['Kansas', -102.05, 36.99, -94.59, 40.0], ['Kentucky', -89.57, 36.5, -81.96, 39.15],
    ['Louisiana', -94.04, 28.93, -88.82, 33.02], ['Maine', -71.08, 43.06, -66.95, 47.46], ['Maryland', -79.49, 37.91, -75.05, 39.72],
    ['Massachusetts', -73.51, 41.24, -69.93, 42.89], ['Michigan', -90.42, 41.7, -82.41, 48.31], ['Minnesota', -97.24, 43.5, -89.49, 49.38],
    ['Mississippi', -91.66, 30.17, -88.1, 35.0], ['Missouri', -95.77, 35.99, -89.1, 40.61], ['Montana', -116.05, 44.36, -104.04, 49.0],
    ['Nebraska', -104.05, 40.0, -95.31, 43.0], ['Nevada', -120.01, 35.0, -114.04, 42.0], ['New Hampshire', -72.56, 42.7, -70.7, 45.31],
    ['New Jersey', -75.56, 38.93, -73.89, 41.36], ['New Mexico', -109.05, 31.33, -103.0, 37.0], ['New York', -79.76, 40.5, -71.86, 45.02],
    ['North Carolina', -84.32, 33.84, -75.46, 36.59], ['North Dakota', -104.05, 45.94, -96.55, 49.0], ['Ohio', -84.82, 38.4, -80.52, 41.98],
    ['Oklahoma', -103.0, 33.62, -94.43, 37.0], ['Oregon', -124.57, 41.99, -116.46, 46.29], ['Pennsylvania', -80.52, 39.72, -74.69, 42.27],
    ['Rhode Island', -71.86, 41.15, -71.12, 42.02], ['South Carolina', -83.35, 32.03, -78.54, 35.22], ['South Dakota', -104.06, 42.48, -96.44, 45.95],
    ['Tennessee', -90.31, 34.98, -81.65, 36.68], ['Texas', -106.65, 25.84, -93.51, 36.5], ['Utah', -114.05, 36.99, -109.04, 42.0],
    ['Vermont', -73.44, 42.73, -71.46, 45.02], ['Virginia', -83.68, 36.54, -75.24, 39.47], ['Washington', -124.85, 45.54, -116.92, 49.0],
    ['West Virginia', -82.64, 37.2, -77.72, 40.64], ['Wisconsin', -92.89, 42.49, -86.25, 47.31], ['Wyoming', -111.06, 40.99, -104.05, 45.01],
    ['Puerto Rico', -67.95, 17.88, -65.22, 18.52], ['Great Lakes states (MI · OH · IN · IL · WI)', -92.9, 36.97, -80.5, 48.31],
    ['Northeast (ME to PA)', -80.6, 38.9, -66.9, 47.5], ['Lower 48 states (very large)', -125.0, 24.4, -66.9, 49.4],
  ] },
  { name: 'Canada', items: [
    ['Alberta', -120.0, 49.0, -110.0, 60.0], ['British Columbia', -139.06, 48.3, -114.03, 60.0], ['Manitoba', -102.0, 49.0, -88.95, 60.0],
    ['New Brunswick', -69.06, 44.6, -63.77, 48.07], ['Newfoundland and Labrador', -67.81, 46.6, -52.6, 60.4], ['Nova Scotia', -66.4, 43.4, -59.7, 47.05],
    ['Ontario', -95.16, 41.68, -74.32, 56.86], ['Prince Edward Island', -64.42, 45.95, -61.97, 47.07], ['Quebec', -79.76, 44.99, -57.1, 62.6],
    ['Saskatchewan', -110.0, 49.0, -101.36, 60.0], ['Yukon', -141.0, 60.0, -123.8, 69.65], ['Northwest Territories', -136.5, 60.0, -102.0, 78.8],
  ] },
  { name: 'Europe', items: [
    ['United Kingdom', -8.65, 49.86, 1.77, 60.86], ['Ireland', -10.5, 51.4, -5.4, 55.4], ['France (mainland)', -5.2, 41.3, 9.6, 51.1],
    ['Germany', 5.87, 47.27, 15.04, 55.06], ['Spain', -9.4, 35.9, 4.4, 43.8], ['Portugal', -9.55, 36.95, -6.19, 42.16], ['Italy', 6.6, 36.6, 18.6, 47.1],
    ['Netherlands', 3.3, 50.75, 7.23, 53.6], ['Belgium', 2.5, 49.5, 6.4, 51.5], ['Switzerland', 5.95, 45.8, 10.5, 47.8], ['Austria', 9.5, 46.4, 17.2, 49.0],
    ['Poland', 14.1, 49.0, 24.2, 54.9], ['Czechia', 12.1, 48.55, 18.9, 51.1], ['Denmark', 8.0, 54.5, 15.2, 57.8], ['Norway', 4.5, 57.9, 31.2, 71.2],
    ['Sweden', 11.0, 55.3, 24.2, 69.1], ['Finland', 19.1, 59.7, 31.6, 70.1], ['Iceland', -24.5, 63.4, -13.5, 66.6], ['Greece', 19.3, 34.8, 29.7, 41.8],
    ['Hungary', 16.1, 45.7, 22.9, 48.6], ['Romania', 20.2, 43.6, 29.7, 48.3], ['Ukraine', 22.1, 44.3, 40.2, 52.4], ['Turkey', 25.6, 35.8, 44.8, 42.1],
  ] },
  { name: 'Americas', items: [
    ['Mexico', -118.4, 14.5, -86.7, 32.7], ['Brazil', -73.99, -33.75, -34.79, 5.27], ['Argentina', -73.6, -55.1, -53.6, -21.8], ['Chile', -75.7, -56.0, -66.4, -17.5],
    ['Colombia', -79.0, -4.3, -66.8, 13.4], ['Peru', -81.4, -18.4, -68.6, -0.03], ['Central America', -92.3, 7.2, -77.1, 18.5], ['Caribbean', -85.0, 10.0, -59.4, 27.3],
  ] },
  { name: 'Asia · Pacific · Africa', items: [
    ['Australia', 112.9, -43.7, 153.7, -10.6], ['New Zealand', 166.4, -47.3, 178.6, -34.4], ['Japan', 122.9, 24.0, 145.9, 45.6], ['South Korea', 125.9, 33.1, 129.6, 38.6],
    ['India', 68.1, 6.7, 97.4, 35.5], ['Pakistan', 60.9, 23.7, 77.8, 37.1], ['Philippines', 116.9, 4.6, 126.6, 21.1], ['Indonesia', 95.0, -11.0, 141.0, 6.1],
    ['Thailand', 97.3, 5.6, 105.6, 20.5], ['Vietnam', 102.1, 8.4, 109.5, 23.4], ['Israel', 34.2, 29.5, 35.9, 33.3], ['Saudi Arabia', 34.5, 16.3, 55.7, 32.2],
    ['South Africa', 16.4, -34.9, 32.9, -22.1], ['Kenya', 33.9, -4.7, 41.9, 5.0], ['Nigeria', 2.7, 4.2, 14.7, 13.9], ['Egypt', 24.7, 22.0, 36.9, 31.7],
  ] },
];

export const REGIONS = new Map();
for (const g of GROUPS) for (const [name, ...box] of g.items) REGIONS.set(slug(name), { name, group: g.name, box });

export function slug(name) { return name.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

// Area of a lon/lat box in km² (spherical, good enough for estimates)
export function areaKm2([w, s, e, n]) {
  const R = 6371, toR = Math.PI / 180;
  return Math.abs(R * R * (e - w) * toR * (Math.sin(n * toR) - Math.sin(s * toR)));
}

// Rough on-disk size of a Protomaps extract. Calibrated on a Great Lakes extract: ~1.4 KB/km² at zoom 14.
export function estimateBytes(box, maxzoom = 14) {
  const perKm2 = { 14: 1500, 13: 800, 12: 350, 11: 160, 10: 80 }[maxzoom] ?? 1500;
  return Math.max(10e6, areaKm2(box) * perKm2);
}

export function boxAround(lat, lon, radiusKm) {
  const dLat = radiusKm / 111, dLon = radiusKm / (111 * Math.cos(lat * Math.PI / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

export function parseBox(f) {
  const b = ['west', 'south', 'east', 'north'].map(k => Number(String(f[k] ?? '').trim()));
  if (b.some(n => !Number.isFinite(n))) throw new Error('All four edges of the box must be numbers.');
  const [w, s, e, n] = b;
  if (w < -180 || e > 180 || s < -90 || n > 90) throw new Error('Longitudes run -180…180 and latitudes -90…90.');
  if (e <= w || n <= s) throw new Error('East must be greater than west, and north greater than south.');
  if ((e - w) * (n - s) > 180 * 60) throw new Error('That box is most of the planet. Pick a region instead.');
  return b;
}
