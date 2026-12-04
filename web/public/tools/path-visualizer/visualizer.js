'use strict';

const byId = (id) => document.getElementById(id);
const map = L.map('map', { preferCanvas: true }).setView([37.77, -122.43], 13);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

const paths = L.layerGroup().addTo(map);
const markers = L.featureGroup().addTo(map);
const positionMarker = L.circleMarker([0, 0], {
    radius: 9, color: '#fff', weight: 3, fillColor: '#182d43', fillOpacity: 1, interactive: false
});
let points = [];
let index = 0;
let timer = null;
let loadVersion = 0;

function report(message) {
    byId('status').textContent = message;
    const debug = byId('debug');
    debug.textContent += '[' + new Date().toLocaleTimeString() + '] ' + message + '\n';
    debug.scrollTop = debug.scrollHeight;
}

function csvPoints(text) {
    const rows = [];
    let row = [];
    let value = '';
    let quoted = false;
    const input = text.replace(/\r\n?/g, '\n') + '\n';
    for (let i = 0; i < input.length; i += 1) {
        const char = input[i];
        if (quoted) {
            if (char === '"' && input[i + 1] === '"') {
                value += '"';
                i += 1;
            } else if (char === '"') {
                quoted = false;
            } else {
                value += char;
            }
        } else if (char === '"' && value === '') {
            quoted = true;
        } else if (char === ',' || char === '\n') {
            row.push(value.trim());
            value = '';
            if (char === '\n') {
                if (row.some(Boolean)) rows.push(row);
                row = [];
            }
        } else {
            value += char;
        }
    }
    if (quoted) throw new Error('CSV contains an unterminated quoted field');
    const header = (rows.shift() ?? []).map((field) => field.toLowerCase());
    if (!header.some((field) => field === 'lat' || field === 'latitude') ||
        !header.some((field) => ['lon', 'lng', 'longitude'].includes(field))) {
        throw new Error('CSV needs latitude and longitude column headers');
    }
    return rows.map((fields, index) => {
        if (fields.length !== header.length) throw new Error('Invalid CSV row ' + (index + 2));
        return Object.fromEntries(header.map((field, column) => [field, fields[column]]));
    });
}

function readTrace(text) {
    text = text.trim();
    if (!text) throw new Error('Enter or upload trace data');
    if (!/^[\[{]/.test(text)) return csvPoints(text);
    const data = JSON.parse(text);
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.points)) return data.points;
    if (Array.isArray(data.coordinates)) return data.coordinates;
    if (Array.isArray(data.devices)) {
        return data.devices.flatMap((device) => (device.actualPath ?? device.coordinates ?? [])
            .map((point) => ({ ...point, deviceId: device.deviceId })));
    }
    throw new Error('Expected an array or a JSON object containing points, coordinates or devices');
}

function normalize(rows) {
    if (!rows.length) throw new Error('No points found');
    const vehicles = new Map();
    let distance = 0;
    let duration = 0;
    const normalized = rows.map((row, index) => {
        const point = Array.isArray(row) ? { lat: row[0], lon: row[1], duration: row[2], name: row[3] } : row;
        const latitude = point?.lat ?? point?.latitude;
        const longitude = point?.lon ?? point?.lng ?? point?.longitude;
        const lat = Number(latitude);
        const lon = Number(longitude);
        if (latitude == null || longitude == null || String(latitude).trim() === '' ||
            String(longitude).trim() === '' || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
            !Number.isFinite(lon) || Math.abs(lon) > 180) {
            throw new Error('Invalid coordinates at point ' + (index + 1));
        }
        const vehicle = String(point.vehicle_id ?? point.deviceId ?? '').trim() || 'Path';
        if (!vehicles.has(vehicle)) {
            const hue = Math.round(vehicles.size * 137.508) % 360;
            vehicles.set(vehicle, { color: 'hsl(' + hue + ', 72%, 40%)', coords: [], timestamp: NaN });
        }
        const route = vehicles.get(vehicle);
        const coords = [lat, lon];
        if (route.coords.length) distance += map.distance(route.coords.at(-1), coords);
        const timestamp = Date.parse(point.timestamp);
        const explicitDuration = Number(point.duration);
        if (point.duration != null && point.duration !== '' && Number.isFinite(explicitDuration) && explicitDuration >= 0) {
            duration += explicitDuration;
        } else if (Number.isFinite(timestamp)) {
            if (Number.isFinite(route.timestamp)) duration += Math.max(0, timestamp - route.timestamp);
        } else {
            duration += 3000;
        }
        route.timestamp = timestamp;
        route.coords.push(coords);
        return { vehicle, coords, name: point.name || 'Point ' + (index + 1),
            seq: point.seq, timestamp: point.timestamp, distance, duration, color: route.color };
    });
    return { normalized, vehicles, distance, duration };
}

function loadRows(rows) {
    const { normalized, vehicles, distance, duration } = normalize(rows);
    stop();
    points = normalized;
    markers.clearLayers();
    paths.clearLayers();
    const legend = byId('vehicles');
    legend.replaceChildren();
    for (const [vehicle, route] of vehicles) {
        L.polyline(route.coords, { color: route.color, weight: 4 }).addTo(paths);
        const item = document.createElement('li');
        item.style.setProperty('--vehicle-color', route.color);
        item.textContent = vehicle + ' · ' + route.coords.length + ' points';
        legend.append(item);
    }
    points.forEach((point, i) => {
        const popup = document.createElement('span');
        popup.textContent = (i + 1) + ' · ' + point.vehicle + ' · ' + point.name;
        L.circleMarker(point.coords, {
            radius: 4, fillColor: point.color, fillOpacity: 0.95, color: '#fff', weight: 1
        }).bindPopup(popup).addTo(markers);
    });
    const speed = duration > 0 ? (distance * 3600 / duration).toFixed(1) + ' km/h' : '—';
    byId('stats').textContent = [
        points.length + ' points · ' + vehicles.size + ' vehicles',
        'Distance ' + (distance / 1000).toFixed(2) + ' km',
        'Duration ' + (duration / 1000).toFixed(1) + ' s',
        'Average speed ' + speed
    ].join('\n');
    byId('route').hidden = false;
    byId('navigation').hidden = false;
    byId('fit').disabled = false;
    byId('toggle').disabled = false;
    byId('jump').max = points.length;
    showPosition(0, false);
    fit();
    report('Loaded ' + points.length + ' points.');
}

function showPosition(next, pan = true) {
    if (!points[next]) return;
    index = next;
    const point = points[index];
    positionMarker.setLatLng(point.coords).addTo(map).bringToFront();
    if (pan) map.panTo(point.coords, { animate: false });
    byId('position').textContent = [
        (index + 1) + ' / ' + points.length + ' · ' + point.vehicle + ' · ' + point.name,
        point.coords.map((value) => value.toFixed(6)).join(', '),
        point.seq != null && point.seq !== '' ? 'Sequence ' + point.seq : '',
        point.timestamp,
        'Progress ' + (point.distance / 1000).toFixed(2) + ' km · ' + (point.duration / 1000).toFixed(1) + ' s'
    ].filter(Boolean).join('\n');
    byId('jump').value = index + 1;
    for (const id of ['first', 'prev']) byId(id).disabled = index === 0;
    for (const id of ['last', 'next']) byId(id).disabled = index === points.length - 1;
    byId('play').disabled = timer !== null || index === points.length - 1;
}

function fit() {
    if (points.length) map.fitBounds(markers.getBounds(), { padding: [24, 24], maxZoom: 17 });
}

function play() {
    if (timer !== null || index >= points.length - 1) return;
    timer = setInterval(() => {
        showPosition(index + 1);
        if (index === points.length - 1) stop();
    }, 1000 / Number(byId('rate').value));
    byId('play').disabled = true;
    byId('stop').disabled = false;
}

function stop() {
    clearInterval(timer);
    timer = null;
    byId('stop').disabled = true;
    byId('play').disabled = index >= points.length - 1;
}

async function loadFile(file) {
    if (!file) return;
    const version = ++loadVersion;
    try {
        const trace = await file.text();
        if (version === loadVersion) loadRows(readTrace(trace));
    } catch (error) {
        if (version === loadVersion) report(error.message);
    }
}

const dropZone = byId('drop-zone');
dropZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropZone.classList.add('drag-over');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropZone.classList.remove('drag-over');
    loadFile(event.dataTransfer.files[0]);
});
byId('trace-file').addEventListener('change', (event) => {
    loadFile(event.target.files[0]);
    event.target.value = '';
});
byId('load-paste').onclick = () => {
    loadVersion += 1;
    try {
        loadRows(readTrace(byId('paste').value));
    } catch (error) {
        report(error.message);
    }
};
byId('sample').onclick = () => {
    loadVersion += 1;
    loadRows([
        { deviceId: 'Demo A', lat: 37.77, lon: -122.43 },
        { deviceId: 'Demo B', lat: 37.779, lon: -122.428 },
        { deviceId: 'Demo A', lat: 37.772, lon: -122.426 },
        { deviceId: 'Demo B', lat: 37.777, lon: -122.423 },
        { deviceId: 'Demo A', lat: 37.774, lon: -122.422 },
        { deviceId: 'Demo B', lat: 37.776, lon: -122.42 }
    ]);
};
byId('first').onclick = () => showPosition(0);
byId('prev').onclick = () => showPosition(index - 1);
byId('next').onclick = () => showPosition(index + 1);
byId('last').onclick = () => showPosition(points.length - 1);
byId('go').onclick = () => {
    const next = Number(byId('jump').value) - 1;
    if (!points[next]) report('Enter a whole point number from 1 to ' + points.length + '.');
    else showPosition(next);
};
byId('play').onclick = play;
byId('stop').onclick = stop;
byId('reset').onclick = () => { stop(); showPosition(0); };
byId('rate').oninput = () => {
    byId('rate-value').textContent = byId('rate').value + '×';
    if (timer !== null) { stop(); play(); }
};
byId('fit').onclick = fit;
byId('toggle').onclick = () => {
    const visible = map.hasLayer(paths);
    if (visible) paths.remove();
    else paths.addTo(map);
    byId('toggle').textContent = visible ? 'Show paths' : 'Hide paths';
};
byId('clear').onclick = () => {
    loadVersion += 1;
    stop();
    points = [];
    paths.clearLayers().addTo(map);
    markers.clearLayers();
    positionMarker.remove();
    byId('route').hidden = true;
    byId('navigation').hidden = true;
    byId('fit').disabled = true;
    byId('toggle').disabled = true;
    byId('toggle').textContent = 'Hide paths';
    byId('paste').value = '';
    byId('debug').textContent = '';
    report('Trace cleared.');
};
