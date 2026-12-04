# GPS Live Manual Simulator

Open `/tools/live-manual-simulator/` from the web app. Load the synthetic sample, upload a JSON file, or paste JSON. Start a simulation, choose which devices to display, and select devices for manual drag control. Continue with the nearest planned point, return to the drag start, or target the nearest geofence. Connectors are generated locally as straight lines.

Input is an array of devices, an object with `devices`, or a single object with `coordinates`. Each device has a `deviceId` and a `coordinates` array of `{lat, lng, duration, speed, name}` objects. Duration is in milliseconds and speed is in km/h. An object with `devices` can also specify `geofences` with `{id, name, lat, lng}` entries and `geofenceRadiiMeters`.

For local playback, leave **Local mode only** selected. To send points, start the mock receiver, clear that checkbox, and start the simulation. **Endpoint URL** defaults to `http://localhost:8787/api/gps`. The tool posts one `{deviceId, lat, lon, timestamp, speed}` record per request. If your receiver requires authentication, enter an optional bearer token and select **Apply Token**. Apply an empty field to clear it. Tokens are held in memory for the current page.

Export actual paths as JSON, geofence crossings as CSV, and the current map as PNG. Leaflet is bundled locally. The map and PNG work without basemap tiles when offline.
