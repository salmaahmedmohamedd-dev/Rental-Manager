// Address -> { area, latitude, longitude } with OpenStreetMap Nominatim (free, no key).
// Best effort: on any problem it returns null and the property is saved without coordinates.
// Nominatim rules: a real User-Agent and max 1 request/second - fine for adding properties by hand.
// Set GEOCODER=off to disable (tests do this).
const cache = require('./cache');

async function geocode(address) {
  if (!address || process.env.GEOCODER === 'off') return null;
  const key = `geo:${address.toLowerCase().replace(/\s+/g, ' ').trim()}`;
  const hit = await cache.getJson(key);
  if (hit) return hit;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&q=${encodeURIComponent(address)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'RentalManager-BUE-Team04/1.0 (university project)', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const [first] = await res.json();
    if (!first) return null;
    const a = first.address || {};
    const out = {
      area: a.suburb || a.neighbourhood || a.quarter || a.city_district || a.town || a.city || null,
      latitude: Number(first.lat), longitude: Number(first.lon),
    };
    if (!Number.isFinite(out.latitude) || !Number.isFinite(out.longitude)) return null;
    await cache.setJson(key, out, 30 * 24 * 3600);
    return out;
  } catch (err) {
    console.warn('[geocode] failed:', err.name);
    return null;
  }
}

module.exports = { geocode };
