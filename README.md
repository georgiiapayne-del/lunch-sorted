# Lunch, Sorted — Melbourne CBD

A Node.js lunch finder centred on 280 Little Collins Street, Melbourne VIC 3000.

## Included
- Nearby restaurants and cafes from Google Places API (New)
- Google ratings and review counts
- Google Place Photos proxy with contributor attribution
- Cuisine, budget, estimated walking-time, break-time and verified-deal filters
- Curatable venue menu highlights and food-photo selection
- Hourly GitHub Actions workflow to expire verified offers

## Not included / limitations
- No live EatClub, Uber Eats or DoorDash feeds. Use only provider-approved APIs or licensed feeds; do not scrape authenticated apps.
- Ratings are Google-only. Do not imply blended ratings without authorised, branch-matched data.
- Google Places photos may show the venue rather than food. Curate before describing a photo as food.
- Walking times are currently estimates based on straight-line distance, not route directions.
- Menu highlights and prices require a separately authorised source or manual verification.
- JSON deal/config files are demo storage, not durable on Render. Move these to managed Postgres before relying on edits or deal ingestion.

## Run locally
Requires Node.js 20+.

```bash
cp .env.example .env
# Add your restricted Google Maps Platform key to .env
npm start
```

Open http://localhost:3000.

## Google Maps Platform setup
1. Select a Google Cloud project and enable billing.
2. Enable Places API (New).
3. Create an API key restricted to Places API. Use server-side restrictions where practical.
4. Add it as `GOOGLE_MAPS_API_KEY` in Render Environment settings. Never commit `.env` or put the key in browser JavaScript.
5. Enable Routes API if implementing true walking directions.

## Curate a venue
Add a Google Place ID to `data/venue-config.json`:

```json
{
  "GOOGLE_PLACE_ID": {
    "cuisine": "Vietnamese",
    "menuHighlights": ["Bún bò Huế", "Cơm tấm", "Bò kho"],
    "foodPhotoName": "places/PLACE_ID/photos/PHOTO_RESOURCE"
  }
}
```

Only set `foodPhotoName` after verifying that the image is a food photo for that branch.

## Verified deals
Only add offers confirmed through an authorised source. Each deal should include its branch Place ID, provider, description, start/end time, verification status, source URL and checked time. Expired offers are marked expired by the scheduled endpoint; this workflow does not discover or scrape offers.

For the expiry workflow, add these GitHub Actions repository secrets after deployment:
- `API_BASE_URL`: deployed app base URL
- `ADMIN_TOKEN`: same long random token configured on Render

## Render deployment
This repository includes `render.yaml`. In Render, create a Blueprint from this repository. The Blueprint proposes a Starter Node web service with a health check at `/api/health`; review the plan before approving it.

After the service is created, set `GOOGLE_MAPS_API_KEY` securely in its Environment settings. The Blueprint generates `ADMIN_TOKEN`. The first deploy may not return live places until the Google key is configured.

Google Maps content must retain required attribution and comply with current Google Maps Platform terms and billing rules.
