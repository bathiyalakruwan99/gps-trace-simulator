# GPS Path Visualizer

Open `/tools/path-visualizer/` from the web app. Drop or choose a trace file, paste its contents, or load the synthetic sample. Use the colour legend, route statistics, and playback controls to explore the trace.

- CLI CSV uses `vehicle_id,seq,timestamp,lat,lon`. CLI JSON contains a `points` array with those fields.
- JSON also accepts arrays of point objects, arrays of `[lat, lon, durationMs, name]` tuples, legacy `coordinates` arrays, and Live Manual Simulator exports. CSV and object points accept `latitude` and `lon`, `lng`, or `longitude` aliases.
- Import order is preserved for navigation and each vehicle’s line, including traces with out-of-order sequence numbers. Statistics sum distances and elapsed times within vehicles. Explicit durations are in milliseconds.

To view data from the mock-receiver workflow, send a route with Path Maker, then export its route JSON and drop it here. The visualizer reads local input and makes no receiver requests.

Leaflet is bundled locally. OpenStreetMap basemap tiles load when a connection is available. Route layers and navigation work over a blank background offline.
