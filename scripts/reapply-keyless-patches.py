#!/usr/bin/env python3
"""Ré-applique les patches keyless de la session 1 sur le checkout frais."""
import sys, pathlib

ROOT = pathlib.Path("/home/z/my-project")

def patch(relpath, old, new, count=1):
    p = ROOT / relpath
    src = p.read_text(encoding="utf-8")
    if new in src:
        print(f"SKIP  {relpath} (déjà patché)")
        return
    if src.count(old) != count:
        print(f"FAIL  {relpath}: motif trouvé {src.count(old)}x (attendu {count})")
        sys.exit(1)
    p.write_text(src.replace(old, new, count), encoding="utf-8")
    print(f"OK    {relpath}")

# ── 1. main.js : boot keyless ──────────────────────────────────────────────
patch("src/main.js",
"""    // Set Google Maps API key for 3D Tiles
    const googleApiKey = import.meta.env.GOOGLE_MAPS_API_KEY;
    if (!googleApiKey) {
      throw new Error('GOOGLE_MAPS_API_KEY not found. Set it as an environment variable.');
    }
    Cesium.GoogleMaps.defaultApiKey = googleApiKey;

    // Expose API key globally for geocoding in locations.js
    window.__GOOGLE_MAPS_API_KEY__ = googleApiKey;""",
"""    // Set Google Maps API key for 3D Tiles. KEYLESS BOOT: when no key is
    // configured we no longer abort — the app degrades to the OSM imagery
    // stack (keyless Re:Earth terrain) and Nominatim-based keyless geocoding,
    // so every non-photoreal layer still works. Photorealistic 3D Tiles,
    // Google Places recovery, and Google geocode precision return the moment
    // a key is set in .env.
    const googleApiKey = import.meta.env.GOOGLE_MAPS_API_KEY;
    if (!googleApiKey) {
      console.warn('[GEV] GOOGLE_MAPS_API_KEY not set — booting KEYLESS: OSM imagery stack, '
        + 'Nominatim geocoding fallback. Photorealistic 3D Tiles and Places stay unavailable '
        + 'until a key is configured in .env.');
    }
    Cesium.GoogleMaps.defaultApiKey = googleApiKey || '';

    // Expose API key globally for geocoding in locations.js ('' = keyless mode)
    window.__GOOGLE_MAPS_API_KEY__ = googleApiKey || '';""")

patch("src/main.js",
"""    loaderStatus.textContent = 'Loading Google 3D Tiles...';
    let tileset = null;
    try {
      // Load Google Photorealistic 3D Tiles
      tileset = await Cesium.createGooglePhotorealistic3DTileset({
        onlyUsingWithGoogleGeocoder: true,
      });
      viewer.scene.primitives.add(tileset);
      // NOTE: Cesium World Terrain intentionally disabled — conflicts with Google 3D Tiles at high zoom.
      // Google Photorealistic 3D Tiles provide their own terrain/elevation.
      viewer.scene.globe.show = false;
    } catch (tileError) {
      console.warn('[Init] Google 3D Tiles unavailable, falling back to Cesium globe:', tileError);
      const tileErrorDetail = describeError(tileError);
      loaderStatus.textContent = `Google 3D Tiles unavailable (${tileErrorDetail}). Continuing in fallback mode...`;
      // Keep Cesium globe visible as fallback instead of aborting the app.
      viewer.scene.globe.show = true;
    }""",
"""    loaderStatus.textContent = googleApiKey ? 'Loading Google 3D Tiles...' : 'Loading keyless globe...';
    let tileset = null;
    if (!googleApiKey) {
      // KEYLESS BOOT — skip the Google tileset request entirely and keep the
      // default Cesium globe visible (MapStackController falls back to OSM).
      viewer.scene.globe.show = true;
    } else {
      try {
        // Load Google Photorealistic 3D Tiles
        tileset = await Cesium.createGooglePhotorealistic3DTileset({
          onlyUsingWithGoogleGeocoder: true,
        });
        viewer.scene.primitives.add(tileset);
        // NOTE: Cesium World Terrain intentionally disabled — conflicts with Google 3D Tiles at high zoom.
        // Google Photorealistic 3D Tiles provide their own terrain/elevation.
        viewer.scene.globe.show = false;
      } catch (tileError) {
        console.warn('[Init] Google 3D Tiles unavailable, falling back to Cesium globe:', tileError);
        const tileErrorDetail = describeError(tileError);
        loaderStatus.textContent = `Google 3D Tiles unavailable (${tileErrorDetail}). Continuing in fallback mode...`;
        // Keep Cesium globe visible as fallback instead of aborting the app.
        viewer.scene.globe.show = true;
      }
    }""")

# ── 2. locations.js : recherche keyless ────────────────────────────────────
patch("src/locations.js",
"""import * as Cesium from 'cesium';
import { viewportBias, placesNearViewRecovery } from './annotations/annotationResolver.js';""",
"""import * as Cesium from 'cesium';
import { viewportBias, placesNearViewRecovery } from './annotations/annotationResolver.js';
import { keylessForwardGeocode } from './geocode/keylessGeocoder.js';""")

patch("src/locations.js",
"""export async function searchAndFlyTo(viewer, query, options = {}) {
  const apiKey = window.__GOOGLE_MAPS_API_KEY__ || import.meta.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error('No Google Maps API key available for geocoding');

  const beforeFly = typeof options.beforeFly === 'function' ? options.beforeFly : null;
  const mayFly = () => beforeFly === null || beforeFly() !== false;

  // Viewport-biased geocode — the same bias annotationResolver's geocodePlace uses:
  // "Sixth Street" spoken over Austin must prefer the Sixth Street on screen, not a
  // same-named road in another city (or the wrong end of town — the W 6th vs E 6th bug).
  let url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;
  const bias = viewportBias(viewer);
  if (bias) url += `&bounds=${bias}`;
  const response = await fetch(url);
  const data = await response.json();""",
"""export async function searchAndFlyTo(viewer, query, options = {}) {
  const apiKey = window.__GOOGLE_MAPS_API_KEY__ || import.meta.env.GOOGLE_MAPS_API_KEY;

  const beforeFly = typeof options.beforeFly === 'function' ? options.beforeFly : null;
  const mayFly = () => beforeFly === null || beforeFly() !== false;

  // Viewport-biased geocode — the same bias annotationResolver's geocodePlace uses:
  // "Sixth Street" spoken over Austin must prefer the Sixth Street on screen, not a
  // same-named road in another city (or the wrong end of town — the W 6th vs E 6th bug).
  const bias = viewportBias(viewer);
  let data;
  if (apiKey) {
    let url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;
    if (bias) url += `&bounds=${bias}`;
    const response = await fetch(url);
    data = await response.json();
  } else {
    // KEYLESS MODE — Nominatim fallback returns Google-shaped JSON, so the
    // parsing below is unchanged. Search stays functional without a key.
    data = await keylessForwardGeocode(query, { biasRect: bias });
  }""")

# ── 3. annotationResolver.js : geocodePlace keyless ────────────────────────
patch("src/annotations/annotationResolver.js",
"""import { lookupNaturalRegionOutline, findNaturalRegion } from '../data/naturalEarthRegions.js';""",
"""import { lookupNaturalRegionOutline, findNaturalRegion } from '../data/naturalEarthRegions.js';
import { keylessForwardGeocode } from '../geocode/keylessGeocoder.js';""")

patch("src/annotations/annotationResolver.js",
"""async function geocodePlace(query, biasRect, signal) {
  const apiKey = window.__GOOGLE_MAPS_API_KEY__ || import.meta.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return null;

  const cacheKey = `${query.toLowerCase()}|${biasRect || ''}`;
  const cached = cacheRead(geocodeCache, cacheKey);
  if (cached !== undefined) return cached;

  let url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;
  if (biasRect) url += `&bounds=${biasRect}`;

  try {
    const response = await fetch(url, { signal });
    const data = await response.json();
    if (data.status !== 'OK' || !data.results?.length) {""",
"""async function geocodePlace(query, biasRect, signal) {
  const apiKey = window.__GOOGLE_MAPS_API_KEY__ || import.meta.env.GOOGLE_MAPS_API_KEY;

  const cacheKey = `${query.toLowerCase()}|${biasRect || ''}`;
  const cached = cacheRead(geocodeCache, cacheKey);
  if (cached !== undefined) return cached;

  try {
    let data;
    if (apiKey) {
      let url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;
      if (biasRect) url += `&bounds=${biasRect}`;
      const response = await fetch(url, { signal });
      data = await response.json();
    } else {
      // KEYLESS MODE — Nominatim fallback, Google-shaped response so the
      // parsing below is unchanged. Voice annotations keep resolving without a key.
      data = await keylessForwardGeocode(query, { biasRect, signal });
    }
    if (data.status !== 'OK' || !data.results?.length) {""")

# ── 4. gevActions.js : radio + reverse geocode keyless ─────────────────────
patch("src/voice/gevActions.js",
"""import { CITY_POIS, findPoiByName, flyToGlobeView, flyToLandmark, flyToPOI, flyToPresetLocation, GLOBE_VIEW, searchAndFlyTo } from '../locations.js';""",
"""import { CITY_POIS, findPoiByName, flyToGlobeView, flyToLandmark, flyToPOI, flyToPresetLocation, GLOBE_VIEW, searchAndFlyTo } from '../locations.js';
import { keylessForwardGeocode, keylessReverseGeocode } from '../geocode/keylessGeocoder.js';""")

patch("src/voice/gevActions.js",
"""  const apiKey = window.__GOOGLE_MAPS_API_KEY__ || import.meta.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error('No Google Maps API key available for Radio location search');
  const controller = new AbortController();
  const cancelFromTurn = () => controller.abort();
  if (options.signal?.aborted) throw radioAbortError();
  options.signal?.addEventListener('abort', cancelFromTurn, { once: true });
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;
    const response = await fetch(url, { signal: controller.signal });
    const body = await response.json();""",
"""  const apiKey = window.__GOOGLE_MAPS_API_KEY__ || import.meta.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey && !query) throw new Error('Radio location search needs a query');
  const controller = new AbortController();
  const cancelFromTurn = () => controller.abort();
  if (options.signal?.aborted) throw radioAbortError();
  options.signal?.addEventListener('abort', cancelFromTurn, { once: true });
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    let body;
    if (apiKey) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;
      const response = await fetch(url, { signal: controller.signal });
      body = await response.json();
    } else {
      // KEYLESS MODE — Nominatim fallback, Google-shaped response.
      body = await keylessForwardGeocode(query, { signal: controller.signal });
    }""")

patch("src/voice/gevActions.js",
"""async function reverseGeocode(latitude, longitude) {
  const apiKey = window.__GOOGLE_MAPS_API_KEY__;
  if (!apiKey || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const key = reverseGeocodeKey(latitude, longitude);
  if (reverseGeocodeCache.has(key)) return reverseGeocodeCache.get(key);
  if (reverseGeocodeInFlight.has(key)) return reverseGeocodeInFlight.get(key);

  const request = (async () => {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${latitude},${longitude}`)}&key=${apiKey}`;
      const response = await fetchWithTimeout(url, {}, 5000);
      const data = await response.json();
      if (data.status !== 'OK' || !data.results?.length) {
        reverseGeocodeCache.set(key, null);
        return null;
      }""",
"""async function reverseGeocode(latitude, longitude) {
  const apiKey = window.__GOOGLE_MAPS_API_KEY__;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const key = reverseGeocodeKey(latitude, longitude);
  if (reverseGeocodeCache.has(key)) return reverseGeocodeCache.get(key);
  if (reverseGeocodeInFlight.has(key)) return reverseGeocodeInFlight.get(key);

  const request = (async () => {
    try {
      let data;
      if (apiKey) {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${latitude},${longitude}`)}&key=${apiKey}`;
        const response = await fetchWithTimeout(url, {}, 5000);
        data = await response.json();
      } else {
        // KEYLESS MODE — Nominatim reverse fallback, Google-shaped response so
        // the address_components parsing below is unchanged.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          data = await keylessReverseGeocode(latitude, longitude, controller.signal);
        } finally {
          clearTimeout(timer);
        }
      }
      if (!data || data.status !== 'OK' || !data.results?.length) {
        reverseGeocodeCache.set(key, null);
        return null;
      }""")

# ── 5. vite.config.js : curl fallback + optimizeDeps ───────────────────────
patch("vite.config.js",
"""    // Expose selected API keys to the browser via import.meta.env.*
    define: {""",
"""    // Dep-scan only the app's own entry — the checkout may contain unrelated
    // tooling/skill folders whose HTML files import packages this app doesn't ship.
    optimizeDeps: {
      entries: ['index.html'],
    },
    // Expose selected API keys to the browser via import.meta.env.*
    define: {""")

print("Tous les patches ré-appliqués.")
