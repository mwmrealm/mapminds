<p align="center">
  <img src="logo.png" width="150" alt="MapMinds compass logo">
</p>

# MapMinds – ZZU Campus Navigator

**Live walking navigation, search and offline maps for Zhengzhou University (郑州大学).**
An installable, bilingual (English / 中文) Progressive Web App that runs entirely in the browser.

> **Software Project Management course project** at Zhengzhou University (郑州大学),
> developed by a Zhengzhou University student. This is not an official university application.

**Live demo:** https://mwmrealm.github.io/mapminds/

---

## Features

**For students, staff and visitors**

- **Live map** of the campus with categories: gates, library, food, parking, bus stops, sports, photo spots, medical and buildings
- **Turn-by-turn walking navigation** with GPS tracking, compass heading, automatic re-routing when you leave the route, and optional voice guidance
- **Walking and cycling routes**, with up to three route options
- **Interactive 3D campus model** with place pins, route overlays and a GPS-following view that switches on when you enter campus
- **Smart search** that understands English, Chinese characters and pinyin, plus alternative names (for example "Main Gate" finds the South Gate)
- **QR codes**: scan a code to jump to a place, and generate QR codes for any place
- **Offline use**: save the map once while online, then use it without internet
- **English / 中文** interface, dark mode, satellite view
- **Emergency shortcuts** and one-tap "open in Amap" for each place
- **Simulate walk** mode to preview a route without moving
- **Installable** on Android, iPhone and desktop (Add to Home Screen)

**For maintainers**

- **Admin dashboard** (`/admin.html`) to add, edit and delete places, upload photos and export CSV
- **Optional live database** with Supabase (sign-in required for editing)
- **CSV and JSON data**: places can also be edited as plain files
- **Automatic checks** with GitHub Actions: validates place data and JavaScript syntax on every push

---

## Tech stack

| Area | Tools |
|---|---|
| Frontend | HTML, CSS (Tailwind build), vanilla JavaScript |
| Map | [Leaflet](https://leafletjs.com/) with OpenStreetMap tiles |
| Routing | OSRM and Valhalla (OpenStreetMap community servers) |
| 3D campus | [Three.js](https://threejs.org/) and GLTFLoader, rendering the bundled `campus.glb` model |
| Offline | Service worker (app shell precache, tile cache) |
| Search | pinyin-pro |
| QR | jsQR (scan) and qrcode.js (generate) |
| Icons | Font Awesome |
| Optional backend | Supabase (database, auth, storage) |
| Hosting | GitHub Pages (static, no build step) |
| CI | GitHub Actions |

All libraries are bundled in `vendor/`, so the app has no build step and works offline.

---

## Project structure

| Path | Description |
|---|---|
| `index.html` | Main app (splash, home, map, offline, steps, settings) |
| `logo.png` | MapMinds compass logo used in the app and this README |
| `app.js` | Map, search, place data loading, QR, settings |
| `nav.js` | GPS, routing and live turn-by-turn navigation |
| `campus3d.js` | Interactive 3D campus view, place pins and route visualization |
| `campus.glb` | 3D campus model loaded by the 3D view |
| `qr.js` | QR code scanning and generation |
| `editor.js` | In-app place editor |
| `i18n.js`, `i18n-extra.js` | English and Chinese text |
| `admin.html`, `admin.js` | Admin dashboard |
| `sw.js` | Service worker for offline use |
| `manifest.json` | PWA manifest |
| `config.js` | Optional settings (Supabase address and public key, extra tile server) |
| `data/places.json` | Place data used by the app |
| `campus-places.csv` | The same places as a spreadsheet-friendly file |
| `campus-graph.json` | Campus path graph (nodes and edges) |
| `map-en.jpg`, `map-zh.jpg` | Illustrated overview maps (unofficial, not to scale) |
| `vendor/three/` | Bundled Three.js runtime and GLTFLoader for the 3D model |
| `vendor/` | Bundled third-party libraries |
| `.github/` | Data validation script and CI workflow |

---

## Run locally

No build step is needed. Serve the folder over HTTP (service workers do not work from `file://`):

```bash
python -m http.server 8080
```

Then open http://localhost:8080.

GPS and installation require **HTTPS**, which GitHub Pages provides automatically. On `localhost`, GPS also works.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then **Save**.
4. Open the URL GitHub shows. The app uses relative paths, so it works under a project address like `https://username.github.io/mapminds/`.

> **Updating the app:** the service worker caches the app files. When you change any cached file, increase `VERSION` at the top of `sw.js` so users receive the update.

---

## Managing places

Places are stored in `data/places.json`. Each place has:

| Field | Meaning |
|---|---|
| `id` | Unique identifier |
| `zh`, `en` | Names in Chinese and English |
| `cat` | Category: `gate`, `library`, `food`, `parking`, `bus`, `sports`, `photo`, `medical`, `building` |
| `lat`, `lon` | Coordinates |
| `conf` | `high` or `approx` (how exact the position is) |
| `code` | Optional QR code ID |
| `aliases` | Other names people may search for |
| `de`, `dz` | Short description in English and Chinese |
| `photos` | Photo paths or links |

The CSV file has an extra `crs` column. Use `wgs84` for GPS coordinates, or `gcj02` for coordinates copied from Chinese map apps. The app converts `gcj02` automatically.

Check your data before committing:

```bash
python .github/validate.py
```

---

## Admin dashboard and live data (optional)

By default the app reads `data/places.json` and needs no server. To edit places from your phone without touching files, you can connect a free [Supabase](https://supabase.com) project:

1. Create a Supabase project with a `places` table, an `admins` table, and a public `photos` storage bucket.
2. Allow **public read** on `places`, and **write access only for emails listed in `admins`** (Row Level Security).
3. Create your admin user in **Authentication → Users**.
4. Put the project address and the **publishable** key in `config.js`:

```js
window.MM_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  anonKey: 'sb_publishable_...'
};
```

5. Open `/admin.html` and sign in.

**Security notes**

- The publishable key is designed to be public, but it is only safe if Row Level Security is enabled. Never put a `service_role` or secret key in this repo.
- Do not commit personal access tokens. If you use the dashboard's GitHub connection, enter the token in the browser only, and use a fine-grained token limited to this repository.

---

## Data sources and credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Walking and cycling routes from the OpenStreetMap community routing servers (OSRM, Valhalla). These are shared public servers, so routing may be slow or unavailable at times.
- Libraries: Leaflet, Font Awesome, pinyin-pro, jsQR, qrcode.js

## Known limitations

- Place positions marked `approx` are estimates and may be off by some meters.
- Routing depends on public community servers and needs internet. Saved map tiles work offline, but new routes need a connection.
- GPS accuracy varies indoors and between buildings.
- The illustrated maps (`map-en.jpg`, `map-zh.jpg`) are an unofficial overview and not to scale. Use the live map for navigation.

## Author

Built by [@mwmrealm](https://github.com/mwmrealm).
