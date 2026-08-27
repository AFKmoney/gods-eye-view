/**
 * Keyless geocoding fallback — OSM Nominatim bridged into Google-Geocoding-shaped
 * responses. Used when no GOOGLE_MAPS_API_KEY is configured so location search,
 * voice annotations, and reverse-geocoded scene context keep working in keyless
 * boot mode (OSM imagery stack).
 *
 * Design contract: every public function returns the same JSON SHAPE the
 * original Google code paths parse, so call sites only branch on "which fetch
 * produced the data", never on the parse itself.
 *
 * Nominatim usage policy: absolute max 1 request/s — all calls are serialized
 * through a promise queue with a >1 s minimum spacing, a bounded response
 * cache, and identical in-flight request coalescing.
 * @module geocode/keylessGeocoder
 */

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const MIN_INTERVAL_MS = 1100;
const CACHE_MAX = 256;

const responseCache = new Map();
const inFlight = new Map();
let lastRequestAt = 0;
let queueTail = Promise.resolve();

function cacheGet(url) {
  if (!responseCache.has(url)) return undefined;
  const value = responseCache.get(url);
  responseCache.delete(url);
  responseCache.set(url, value);
  return value;
}

function cacheSet(url, value) {
  responseCache.set(url, value);
  if (responseCache.size > CACHE_MAX) {
    responseCache.delete(responseCache.keys().next().value);
  }
}

function enqueue(url, signal) {
  const run = queueTail.then(async () => {
    const wait = Math.max(0, lastRequestAt + MIN_INTERVAL_MS - Date.now());
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    const response = await fetch(url, { signal, headers: { 'Accept': 'application/json' } });
    if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);
    return response.json();
  });
  queueTail = run.catch(() => {});
  return run;
}

async function nominatimGet(pathWithQuery, signal) {
  const url = `${NOMINATIM_BASE}${pathWithQuery}`;
  const cached = cacheGet(url);
  if (cached !== undefined) return cached;
  if (inFlight.has(url)) return inFlight.get(url);
  const promise = enqueue(url, signal)
    .then((data) => {
      cacheSet(url, data);
      return data;
    })
    .finally(() => inFlight.delete(url));
  inFlight.set(url, promise);
  return promise;
}

/** "swlat,swlng|nelat,nelng" (viewportBias Google bounds) → Nominatim viewbox "west,north,east,south". */
function googleBoundsToViewbox(biasRect) {
  const halves = String(biasRect || '').split('|');
  const parts = (halves.length === 2 ? halves : [String(biasRect || '')])
    .flatMap((half) => half.split(','))
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [south, west, north, east] = parts;
  return { west, north, east, south };
}

/** Nominatim boundingbox [south, north, west, east] (strings) → Google bounds shape. */
function bboxToGoogleBounds(boundingBox) {
  if (!Array.isArray(boundingBox) || boundingBox.length !== 4) return null;
  const [south, north, west, east] = boundingBox.map(Number);
  if ([south, north, west, east].some((n) => !Number.isFinite(n))) return null;
  return {
    southwest: { lat: south, lng: west },
    northeast: { lat: north, lng: east },
  };
}

const ADDRESS_KEY_TO_GOOGLE_TYPE = {
  house_number: 'street_number',
  road: 'route',
  pedestrian: 'route',
  footway: 'route',
  cycleway: 'route',
  neighbourhood: 'neighborhood',
  neighborhood: 'neighborhood',
  suburb: 'sublocality',
  city_district: 'sublocality_level_1',
  quarter: 'sublocality_level_1',
  village: 'locality',
  town: 'locality',
  city: 'locality',
  municipality: 'locality',
  postal_town: 'postal_town',
  county: 'administrative_area_level_2',
  state_district: 'administrative_area_level_2',
  state: 'administrative_area_level_1',
  province: 'administrative_area_level_1',
  region: 'administrative_area_level_1',
  postcode: 'postal_code',
  country: 'country',
  continent: 'political',
  island: 'natural',
  archipelago: 'natural',
  peak: 'natural',
  volcano: 'natural',
  airport: 'airport',
  aerodrome: 'airport',
  stadium: 'stadium',
  university: 'university',
  hospital: 'hospital',
};

const CLASS_TYPE_TO_GOOGLE_TYPES = {
  'place/country': ['country', 'political'],
  'place/state': ['administrative_area_level_1', 'political'],
  'place/region': ['administrative_area_level_1', 'political'],
  'place/province': ['administrative_area_level_2', 'political'],
  'place/district': ['administrative_area_level_2', 'political'],
  'place/county': ['administrative_area_level_2', 'political'],
  'place/municipality': ['administrative_area_level_2', 'political'],
  'place/city': ['locality', 'political'],
  'place/town': ['locality', 'political'],
  'place/village': ['locality', 'political'],
  'place/hamlet': ['locality', 'political'],
  'place/suburb': ['sublocality', 'political'],
  'place/borough': ['sublocality', 'political'],
  'place/neighbourhood': ['neighborhood', 'political'],
  'place/quarter': ['neighborhood', 'political'],
  'boundary/administrative': ['political'],
  'boundary/national_park': ['park'],
  'natural/bay': ['natural'],
  'natural/peak': ['natural'],
  'natural/volcano': ['natural'],
  'natural/desert': ['natural'],
  'natural/range': ['natural'],
  'natural/island': ['natural'],
  'aeroway/aerodrome': ['airport'],
  'amenity/university': ['university'],
  'amenity/hospital': ['hospital'],
  'amenity/stadium': ['stadium'],
  'tourism/attraction': ['tourist_attraction'],
  'tourism/museum': ['museum'],
  'highway/primary': ['route'],
  'highway/secondary': ['route'],
  'highway/residential': ['route'],
  'highway/motorway': ['route'],
};

function deriveTypes(item) {
  const types = new Set();
  const mapped = CLASS_TYPE_TO_GOOGLE_TYPES[`${item.class}/${item.type}`];
  if (Array.isArray(mapped)) mapped.forEach((t) => types.add(t));
  const address = item.address || {};
  for (const [key, googleType] of Object.entries(ADDRESS_KEY_TO_GOOGLE_TYPE)) {
    if (address[key] != null) types.add(googleType);
  }
  if (types.size === 0) types.add('political');
  return [...types];
}

function buildAddressComponents(item) {
  const address = item.address || {};
  const components = [];
  const ownName = String(item.name || '').trim();
  if (ownName) {
    components.push({
      long_name: ownName,
      short_name: ownName,
      types: deriveTypes(item).filter((t) => t !== 'political'),
    });
  }
  for (const [key, value] of Object.entries(address)) {
    if (key === 'country_code' || value == null) continue;
    const googleType = ADDRESS_KEY_TO_GOOGLE_TYPE[key] || key;
    components.push({
      long_name: String(value),
      short_name: key === 'country' ? address.country_code || String(value) : String(value),
      types: [googleType],
    });
  }
  return components;
}

function toGoogleResult(item) {
  return {
    place_id: item.place_id,
    formatted_address: item.display_name,
    geometry: {
      location: { lat: Number(item.lat), lng: Number(item.lon) },
      bounds: bboxToGoogleBounds(item.boundingbox),
    },
    types: deriveTypes(item),
    address_components: buildAddressComponents(item),
  };
}

const OK = (results) => ({ status: 'OK', results });
const ZERO = () => ({ status: 'ZERO_RESULTS', results: [] });

function firstResult(payload) {
  const item = Array.isArray(payload) ? payload[0] : payload;
  if (!item || item.error || item.lat == null || item.lon == null) return null;
  return item;
}

/**
 * Forward-geocode a place name via Nominatim, returning Google-shaped JSON.
 * @param {string} query
 * @param {{biasRect?: string|null, signal?: AbortSignal, bounded?: boolean}} [options]
 * @returns {Promise<{status: string, results: object[]}>}
 */
export async function keylessForwardGeocode(query, options = {}) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return ZERO();
  const params = new URLSearchParams({
    q: trimmed,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '1',
  });
  const viewbox = googleBoundsToViewbox(options.biasRect);
  if (viewbox) {
    params.set('viewbox', `${viewbox.west},${viewbox.north},${viewbox.east},${viewbox.south}`);
    if (options.bounded) params.set('bounded', '1');
  }
  try {
    const payload = await nominatimGet(`/search?${params.toString()}`, options.signal);
    const item = firstResult(payload);
    return item ? OK([toGoogleResult(item)]) : ZERO();
  } catch {
    return { status: 'UNKNOWN_ERROR', results: [] };
  }
}

/**
 * Reverse-geocode coordinates via Nominatim, returning Google-shaped JSON.
 * @returns {Promise<{status: string, results: object[]}|null>}
 */
export async function keylessReverseGeocode(latitude, longitude, signal) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const params = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    format: 'jsonv2',
    addressdetails: '1',
    zoom: '17',
  });
  try {
    const payload = await nominatimGet(`/reverse?${params.toString()}`, signal);
    const item = firstResult(payload);
    return item ? OK([toGoogleResult(item)]) : ZERO();
  } catch {
    return null;
  }
}

/** True when a Google Maps API key is configured client-side. */
export function hasGoogleMapsKey() {
  const fromWindow = typeof window !== 'undefined' ? window.__GOOGLE_MAPS_API_KEY__ : '';
  return Boolean(fromWindow || import.meta.env.GOOGLE_MAPS_API_KEY);
}
