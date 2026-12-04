# GPS QA Toolkit

With Node 24 installed, run these commands from the repository root.

```sh
cd web
npm install
npm run dev
```

Open the local URL printed by Vite. The dev command also starts the receiver on loopback port 8787, or the port specified by `PORT`. If that port is occupied, the web app starts and leaves the existing service running. After dependency installation, local simulation, editing, import, export, and dispatch to the local receiver work offline.

## Pages

- **Home** links to the fleet simulator, scenario builder, and the separately hosted Path Visualizer, Live Manual Simulator, and Path Maker under `/tools/`.
- **Fleet Simulator** loads device traces and geofences, runs and scrubs playback, supports manual movement and per-device controls, compares geofence events, exports paths, and saves or restores sessions.
- **Scenario Builder** edits routes, geofences, devices and scenario presets, generates scenario JSON, validates output, and imports or exports projects, combined JSON and per-device ZIPs. The saved scenario library uses this browser's local storage.

The offline map displays a coordinate grid. Enable **Online maps** to load OpenStreetMap tiles, search places with Nominatim and use OSRM for road routing. Those services require internet access. Offline routes use straight-line interpolation.

## Send a sample to the receiver

1. Open **Fleet Simulator**. In **Endpoint**, use `http://localhost:8787/api/gps`, or edit the URL to match your receiver port.
2. Clear **Local mode only**, load the sample under **Device Data**, then start playback. The optional bearer token lives in memory and is cleared when the endpoint changes or a session loads.
3. Open `http://localhost:8787/api/gps/received` to see counts by device and the most recent 50 accepted points. Send a DELETE request to the same URL to clear history.

To run a standalone receiver, run `node mock-receiver/server.mjs` from the repository root. To simulate failures, start it before the web app with `node mock-receiver/server.mjs --fail-rate 0.1 --latency-ms 200`. Both options apply to ingestion.

POST one point or an array to `/api/gps`. Each point needs a string `deviceId` (or `vehicle_id`), numeric `lat` and `lon` (or `lng`), and an ISO date-time with a time zone. Numeric `speed` is optional. The response reports an accepted count and indexed rejection reasons. An entirely rejected batch returns HTTP 400.

To build the web app, run `npm run build` in `web/`. Run receiver tests from the repository root with `node --test mock-receiver/`.
