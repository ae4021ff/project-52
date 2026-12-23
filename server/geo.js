// Place name to coordinates, while online. OpenStreetMap's Nominatim first (free-form: "Columbus, OH", a postcode, a street
// address), Open-Meteo's geocoder as a fallback (town names). No key, no account; the query is the only thing sent.
const UA = { 'User-Agent': 'Project52/1.0 (household offline box; +https://github.com/ae4021ff/project-52)' };
const cache = new Map();
const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 120);

async function nominatim(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=5&accept-language=en`, { headers: UA, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`Nominatim ${r.status}`);
  return (await r.json()).map(x => ({ name: clean(x.display_name), lat: Number(x.lat), lon: Number(x.lon), kind: x.addresstype || x.type || '', source: 'OpenStreetMap' })).filter(x => Number.isFinite(x.lat) && Number.isFinite(x.lon));
}
async function openMeteo(q) {
  const name = q.split(',')[0].trim(); if (!name) return [];
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=en&format=json`, { headers: UA, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const rest = q.split(',').slice(1).join(',').toLowerCase();
  const list = ((await r.json()).results || []).map(x => ({ name: [x.name, x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude, kind: 'place', source: 'Open-Meteo', admin1: x.admin1 || '', country: x.country || '' }));
  // "Columbus, OH": prefer the hit whose region or country the user named
  const pick = rest ? list.filter(x => rest.includes(x.admin1.toLowerCase()) || rest.includes(x.country.toLowerCase()) || (US[rest.trim()] && x.admin1.toLowerCase() === US[rest.trim()])) : [];
  return (pick.length ? pick.concat(list.filter(x => !pick.includes(x))) : list).map(({ admin1, country, ...x }) => x);
}
const US = Object.fromEntries('al alabama,ak alaska,az arizona,ar arkansas,ca california,co colorado,ct connecticut,de delaware,fl florida,ga georgia,hi hawaii,id idaho,il illinois,in indiana,ia iowa,ks kansas,ky kentucky,la louisiana,me maine,md maryland,ma massachusetts,mi michigan,mn minnesota,ms mississippi,mo missouri,mt montana,ne nebraska,nv nevada,nh new hampshire,nj new jersey,nm new mexico,ny new york,nc north carolina,nd north dakota,oh ohio,ok oklahoma,or oregon,pa pennsylvania,ri rhode island,sc south carolina,sd south dakota,tn tennessee,tx texas,ut utah,vt vermont,va virginia,wa washington,wv west virginia,wi wisconsin,wy wyoming'.split(',').map(p => { const [k, ...v] = p.split(' '); return [k, v.join(' ')]; }));

// Returns [{ name, lat, lon, kind, source }], best first; [] when nothing matched; throws only when offline or both services failed.
export async function geocode(query) {
  const q = clean(query); if (q.length < 2) return [];
  const hit = cache.get(q.toLowerCase()); if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.list;
  let list = [], errors = [];
  try { list = await nominatim(q); } catch (e) { errors.push(e.message); }
  if (!list.length) { try { list = await openMeteo(q); } catch (e) { errors.push(e.message); } }
  if (!list.length && errors.length === 2) throw new Error(`Could not reach a geocoding service (${errors.join('; ')}). Is the box online?`);
  cache.set(q.toLowerCase(), { at: Date.now(), list });
  return list;
}
export const looksLikeCoords = s => /^\s*-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?\s*$/.test(String(s || ''));
