import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.PORT || 3000);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const ROOT = process.cwd();
const DEALS_FILE = path.join(ROOT, "data", "deals.json");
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
async function getPlaces() {
  // Lunch Sorted now uses only the user's Georgia Verified shortlist.
  // No Google Places, Routes, photo, ratings, or discovery requests are made.
  const curatedData = await readJson(GEORGIA_VERIFIED_FILE, { venues: [] });
  const venues = (curatedData.venues || []).map(item => ({
    ...item,
    placeId: item.id,
    source: "Georgia Verified",
    location: null,
    walkingMinutes: null,
    walkingDistanceMetres: null,
    rating: null,
    reviewCount: null,
    priceLevel: null,
    photos: [],
    menuHighlights: [],
    verifiedDeals: []
  }));
  return venues;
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
      const curatedData = await readJson(GEORGIA_VERIFIED_FILE, { venues: [] });\n      return send(res, 200, { ok: true, source: "Georgia Verified", venueCount: curatedData.venues?.length || 0, office: "280 Little Collins Street, Melbourne VIC 3000" });
    }
    if (req.method === "GET" && url.pathname === "/api/places") {
      const places = await getPlaces();
      return send(res, 200, { fetchedAt: new Date().toISOString(), source: "Georgia Verified", places });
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
