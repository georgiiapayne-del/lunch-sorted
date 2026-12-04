import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.PORT || 3000);
const GOOGLE_API_KEY = process.env.GOOGLE_MAPS_API_KEY;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const ROOT = process.cwd();
const DEALS_FILE = path.join(ROOT, "data", "deals.json");
const VENUE_CONFIG_FILE = path.join(ROOT, "data", "venue-config.json");
const GEORGIA_VERIFIED_FILE = path.join(ROOT, "data", "georgia-verified.json");
const OFFICE = { latitude: -37.81515, longitude: 144.96365 };
const SEARCH_RADIUS_METRES = 1700;
// Search distinct CBD zones rather than five heavily overlapping circles.
// Offsets are roughly 2.2 km north/south and 2.2 km east/west.
const SEARCH_OFFSETS = [
  [0, 0],
  [0.0200, 0],
  [-0.0200, 0],
  [0, 0.0280],
  [0, -0.0280]
];

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, "utf8")); }
  catch { return fallback; }
}
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}
function send(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(value));
}
async function google(pathname, body) {
  if (!GOOGLE_API_KEY) throw new Error("GOOGLE_MAPS_API_KEY is not configured");
  const response = await fetch(`https://places.googleapis.com/v1/${pathname}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": GOOGLE_API_KEY,
      "X-Goog-FieldMask": [
        "places.id","places.displayName","places.formattedAddress","places.location",
        "places.rating","places.userRatingCount","places.priceLevel","places.types",
        "places.googleMapsUri","places.websiteUri","places.nationalPhoneNumber",
        "places.regularOpeningHours","places.currentOpeningHours","places.photos"
      ].join(",")
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Google Places returned ${response.status}: ${await response.text()}`);
  return response.json();
}
async function getWalkingRoutes(places) {
  if (!GOOGLE_API_KEY || !places.length) return new Map();
  try {
    const response = await fetch("https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_API_KEY,
        "X-Goog-FieldMask": "originIndex,destinationIndex,duration,distanceMeters,status,condition"
      },
      body: JSON.stringify({
        origins: [{ waypoint: { location: { latLng: OFFICE } } }],
        destinations: places.filter(p => p.location).map(p => ({
          waypoint: { location: { latLng: p.location } }
        })),
        travelMode: "WALK"
      })
    });
    if (!response.ok) {
      console.warn("Google Routes unavailable; showing clearly labelled distance estimates:", response.status, await response.text());
      return new Map();
    }
    const rows = await response.json();
    const destinations = places.filter(p => p.location);
    return new Map((Array.isArray(rows) ? rows : []).filter(r => r.condition === "ROUTE_EXISTS" && r.status?.code === 0).map(r => {
      const seconds = Number.parseFloat(String(r.duration || "0").replace("s", ""));
      return [destinations[r.destinationIndex]?.id, {
        walkingMinutes: Math.max(1, Math.ceil(seconds / 60)),
        walkingDistanceMetres: r.distanceMeters ?? null
      }];
    }).filter(([id]) => id));
  } catch (error) {
    console.warn("Google Routes request failed; using estimates:", error.message);
    return new Map();
  }
}
async function getPlaces() {
  // Separate search zones reduce duplicate results from Google's 20-result Nearby Search cap.
  const searches = await Promise.all(SEARCH_OFFSETS.map(([latOffset, lngOffset]) =>
    google("places:searchNearby", {
      includedTypes: ["restaurant", "cafe", "bakery", "meal_takeaway", "sandwich_shop", "fast_food_restaurant", "food_court"],
      maxResultCount: 20,
      rankPreference: "DISTANCE",
      locationRestriction: { circle: {
        center: { latitude: OFFICE.latitude + latOffset, longitude: OFFICE.longitude + lngOffset },
        radius: SEARCH_RADIUS_METRES
      }},
      languageCode: "en-AU",
      regionCode: "AU"
    })
  ));
  const unique = new Map();
  for (const result of searches) for (const place of result.places || []) {
    if (place.id) unique.set(place.id, place);
  }
  const rawPlaces = [...unique.values()];
  const routes = await getWalkingRoutes(rawPlaces);
  const config = await readJson(VENUE_CONFIG_FILE, {});
  const deals = await readJson(DEALS_FILE, []);
  const now = new Date();
  const livePlaces = rawPlaces.map(p => {
    const c = config[p.id] || {};
    const activeDeals = deals.filter(d => d.placeId === p.id && d.status === "verified" && new Date(d.endsAt) > now);
    return {
      placeId: p.id,
      name: p.displayName?.text || "Unnamed venue",
      address: p.formattedAddress || "",
      location: p.location || null,
      ...(routes.get(p.id) || {}),
      rating: p.rating ?? null,
      reviewCount: p.userRatingCount ?? null,
      priceLevel: p.priceLevel || null,
      types: p.types || [],
      mapsUrl: p.googleMapsUri || "",
      website: p.websiteUri || "",
      phone: p.nationalPhoneNumber || "",
      openingHours: p.currentOpeningHours?.weekdayDescriptions || p.regularOpeningHours?.weekdayDescriptions || [],
      photos: (p.photos || []).slice(0, 5).map(photo => ({
        name: photo.name,
        width: photo.widthPx,
        height: photo.heightPx,
        attributions: photo.authorAttributions || [],
        curatedFoodPhoto: c.foodPhotoName ? photo.name === c.foodPhotoName : false
      })),
      menuHighlights: c.menuHighlights || [],
      cuisine: c.cuisine || (p.types || []).find(t => t.includes("restaurant"))?.replaceAll("_", " ") || "Restaurant",
      verifiedDeals: activeDeals,
      source: "Google Places"
    };
  });
  const curatedData = await readJson(GEORGIA_VERIFIED_FILE, { venues: [] });
  const normalise = value => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const curated = (curatedData.venues || []).map(item => {
    const match = livePlaces.find(place => normalise(place.name) === normalise(item.name));
    return match ? {
      ...item,
      ...match,
      id: item.id,
      source: "Georgia Verified",
      group: item.group,
      openingHours: match.openingHours?.length ? match.openingHours : [item.openingHours],
      mapsUrl: match.mapsUrl || item.mapsUrl,
      cuisine: item.cuisine
    } : item;
  });
  const liveNames = new Set(curated.map(item => normalise(item.name)));
  return [...curated, ...livePlaces.filter(item => !liveNames.has(normalise(item.name)))];
}
async function expireDeals() {
  const deals = await readJson(DEALS_FILE, []);
  const now = Date.now();
  const updated = deals.map(d => new Date(d.endsAt).getTime() <= now && d.status === "verified"
    ? { ...d, status: "expired" } : d);
  await writeJson(DEALS_FILE, updated);
  return updated.filter(d => d.status === "expired").length;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (req.method === "GET" && url.pathname === "/api/health") {
      return send(res, 200, { ok: true, googleConfigured: Boolean(GOOGLE_API_KEY), office: "280 Little Collins Street, Melbourne VIC 3000" });
    }
    if (req.method === "GET" && url.pathname === "/api/places") {
      const places = await getPlaces();
      return send(res, 200, { fetchedAt: new Date().toISOString(), source: "Google Places API (New)", places });
    }
    if (req.method === "GET" && url.pathname === "/api/photo") {
      const photoName = url.searchParams.get("name") || "";
      if (!/^places\/[^/]+\/photos\/[^/]+$/.test(photoName)) return send(res, 400, { error: "Invalid photo resource name" });
      if (!GOOGLE_API_KEY) return send(res, 503, { error: "Google Maps API key is not configured" });
      const photoUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=1000&key=${encodeURIComponent(GOOGLE_API_KEY)}`;
      const image = await fetch(photoUrl);
      if (!image.ok) return send(res, image.status, { error: "Google photo request failed" });
      res.writeHead(200, {
        "content-type": image.headers.get("content-type") || "image/jpeg",
        "cache-control": "no-store"
      });
      return res.end(Buffer.from(await image.arrayBuffer()));
    }
    if (req.method === "POST" && url.pathname === "/api/admin/expire-deals") {
      if (!ADMIN_TOKEN || req.headers.authorization !== `Bearer ${ADMIN_TOKEN}`) return send(res, 401, { error: "Unauthorised" });
      const expired = await expireDeals();
      return send(res, 200, { ok: true, expired, checkedAt: new Date().toISOString() });
    }
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(302, { location: "/index.html" }); return res.end();
    }
    const filePath = path.join(ROOT, url.pathname === "/" ? "index.html" : url.pathname);
    if (!filePath.startsWith(ROOT)) return send(res, 403, { error: "Forbidden" });
    const ext = path.extname(filePath);
    const types = { ".html":"text/html; charset=utf-8", ".css":"text/css", ".js":"text/javascript", ".json":"application/json" };
    const content = await fs.readFile(filePath);
    res.writeHead(200, { "content-type": types[ext] || "application/octet-stream" });
    return res.end(content);
  } catch (error) {
    return send(res, 502, { error: error.message });
  }
});
server.listen(PORT, () => console.log(`Lunch, Sorted listening on ${PORT}`));
