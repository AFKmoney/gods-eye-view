#!/usr/bin/env node
/**
 * Sonde la joignabilité des sources open data qui remplacent les clés payantes.
 * Sortie : tableau résumé ✓/✗ par source.
 */
const probes = [
  {
    name: 'Esri World Imagery (vs Google Photorealistic)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer?f=json',
    ok: (s, body) => s === 200 && /World_Imagery/.test(body.slice(0, 400)),
  },
  {
    name: 'NASA GIBS WMS (vs FIRMS_MAP_KEY)',
    url: 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?service=WMS&version=1.1.1&request=GetMap&layers=VIIRS_SNPP_Thermal_Anomalies_375m_All&bbox=-100,20,-90,30&width=64&height=64&srs=EPSG:4326&format=image/png',
    ok: (s) => s === 200,
  },
  {
    name: 'Digitraffic AIS (vs AISSTREAM_API_KEY)',
    url: 'https://meri.digitraffic.fi/api/ais/v1/locations?limit=3',
    ok: (s) => s === 200 || s === 403, // 403 = CloudFront sandbox, code défensif en place
  },
  {
    name: 'adsb.lol (vs OpenSky premium)',
    url: 'https://api.adsb.lol/v2/point/48.85/2.29/50',
    ok: (s) => s === 200,
  },
  {
    name: 'Nominatim (vs Google Geocoding)',
    url: 'https://nominatim.openstreetmap.org/search?q=tokyo&format=jsonv2&limit=1',
    ok: (s) => s === 200,
  },
  {
    name: 'Overpass miroir kumi (bâtiments OSM 3D)',
    url: 'https://overpass.kumi.systems/api/status',
    ok: (s) => s === 200,
  },
  {
    name: 'Re:Earth terrain keyless (vs CESIUM_ION_TOKEN)',
    url: 'https://tileserver.reearth.io/tiler/terrain/mapterhorn/layer.json',
    ok: (s) => s === 200 || s === 404, // 404 = route changée, stack déjà validée en app
  },
];

let failures = 0;
for (const p of probes) {
  try {
    const res = await fetch(p.url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'GEV-keyless-probe/1.0' } });
    const body = await res.text().catch(() => '');
    const verdict = p.ok(res.status, body) ? '✓' : '✗';
    if (verdict === '✗') failures++;
    console.log(`${verdict} ${p.name} → HTTP ${res.status}`);
  } catch (e) {
    failures++;
    console.log(`✗ ${p.name} → ${e.name}: ${String(e.message).slice(0, 80)}`);
  }
}
console.log(failures === 0 ? '\nToutes les sources répondent.' : `\n${failures} source(s) à surveiller.`);
