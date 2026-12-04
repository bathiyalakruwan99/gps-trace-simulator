# GPS Path Maker

Open `/tools/path-maker/` from the web app. Click the map, drag the vehicle marker, or enter latitude and longitude to add points. Set a device ID, reported speed in km/h, and the interval in milliseconds. The speed is sent as point metadata. Route replay waits the interval between requests. The JSON export and batch timestamps use the interval between drawn points.

To send to the mock receiver, start it and leave **Endpoint URL** at `http://localhost:8787/api/gps`. Send the current point, enable sending as you draw, replay the route, or send it as a batch. **Test endpoint** posts a synthetic test point. If your receiver requires authentication, enter a bearer token in the optional field. It is held in memory for the current page. The debug console shows HTTP status and response text.

Each posted point has `{deviceId, lat, lon, timestamp, speed}`. **Export route JSON** downloads an array of those records that you can load in Path Visualizer or POST to the mock receiver. Drawing and export work offline with bundled Leaflet. OpenStreetMap basemap tiles load when a connection is available.
