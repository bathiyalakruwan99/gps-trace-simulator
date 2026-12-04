'use strict';

const byId = (id) => document.getElementById(id);
const defaultPosition = [37.77, -122.43];
const map = L.map('map').setView(defaultPosition, 14);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);
const routeLine = L.polyline([], { color: '#165da5', weight: 4 }).addTo(map);
const waypoints = L.layerGroup().addTo(map);
const marker = L.marker(defaultPosition, {
    draggable: true,
    title: 'Drag to add a point',
    alt: 'Vehicle marker',
    icon: L.divIcon({ className: 'vehicle-marker', iconSize: [24, 24], iconAnchor: [12, 12] })
}).addTo(map);

const points = [];
const pendingAutoSends = [];
let sending = false;
let replayController = null;
byId('token').value = '';
byId('auto').checked = false;

function log(message) {
    const debug = byId('debug');
    debug.textContent += '[' + new Date().toLocaleTimeString() + '] ' + message + '\n';
    debug.scrollTop = debug.scrollHeight;
}

function updateControls() {
    const empty = points.length === 0;
    for (const id of ['undo', 'clear', 'fit', 'export']) byId(id).disabled = empty;
    for (const id of ['replay', 'batch']) byId(id).disabled = empty || sending;
    for (const id of ['send-point', 'test']) byId(id).disabled = sending;
    byId('stop').disabled = !replayController || replayController.signal.aborted;
}

function numberField(id) {
    const input = byId(id);
    if (!input.value || !input.checkValidity() || !Number.isFinite(input.valueAsNumber)) {
        throw new Error('Enter a valid ' + id + ' value');
    }
    return input.valueAsNumber;
}

function coordinates() {
    return L.latLng(numberField('lat'), numberField('lon'));
}

function setPosition(point) {
    marker.setLatLng(point);
    byId('lat').value = point.lat.toFixed(6);
    byId('lon').value = point.lng.toFixed(6);
}

function traceSettings() {
    const deviceId = byId('device').value.trim();
    if (!deviceId) throw new Error('Enter a device ID');
    return { deviceId, speed: numberField('speed') };
}

function payload(point, settings, time) {
    return {
        deviceId: settings.deviceId,
        lat: Number(point.lat.toFixed(6)),
        lon: Number(point.lng.toFixed(6)),
        timestamp: new Date(time).toISOString(),
        speed: settings.speed
    };
}

function routePayload(route, settings, interval) {
    const start = Date.now();
    return route.map((point, index) => payload(point, settings, start + index * interval));
}

function addPoint(position) {
    const point = position.wrap();
    setPosition(point);
    points.push(point);
    L.circleMarker(point, {
        radius: 5, color: '#fff', weight: 1.5, fillColor: '#165da5', fillOpacity: 1
    }).addTo(waypoints);
    redraw();
    log('Added point ' + points.length + ' at ' + byId('lat').value + ', ' + byId('lon').value);
    if (byId('auto').checked) {
        try {
            pendingAutoSends.push({ body: payload(point, traceSettings(), Date.now()), endpoint: connection() });
            sendQueuedPoint();
        } catch (error) {
            log('Automatic send failed. ' + error.message);
        }
    }
}

function redraw() {
    routeLine.setLatLngs(points);
    let distance = 0;
    for (let i = 1; i < points.length; i += 1) distance += map.distance(points[i - 1], points[i]);
    byId('route-info').textContent = points.length + ' points · ' + (distance / 1000).toFixed(2) + ' km';
    updateControls();
}

function connection() {
    const url = new URL(byId('endpoint').value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Enter an HTTP or HTTPS Endpoint URL without credentials');
    }
    const token = byId('token').value.trim().replace(/^Bearer\s+/i, '');
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return { url, token, headers };
}

async function post(body, endpoint, signal) {
    const timeout = AbortSignal.timeout(10000);
    const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: endpoint.headers,
        body: JSON.stringify(body),
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    const text = await response.text();
    const safeText = endpoint.token ? text.replaceAll(endpoint.token, '[redacted]') : text;
    log('POST · HTTP ' + response.status + (safeText ? '\n' + safeText : ''));
    if (!response.ok) throw new Error('Receiver returned HTTP ' + response.status);
}

async function runSend(label, action, replay = false) {
    if (sending) return;
    sending = true;
    replayController = replay ? new AbortController() : null;
    updateControls();
    const output = byId('send-status');
    output.textContent = label + '…';
    try {
        await action(replayController?.signal);
        output.textContent = label + ' complete.';
    } catch (error) {
        output.textContent = replayController?.signal.aborted ? 'Replay stopped.' : label + ' failed. ' + error.message;
        log(output.textContent);
    } finally {
        replayController = null;
        sending = false;
        updateControls();
        sendQueuedPoint();
    }
}

function sendQueuedPoint() {
    if (sending || !pendingAutoSends.length) return;
    const { body, endpoint } = pendingAutoSends.shift();
    void runSend('Send point', () => post(body, endpoint));
}

function sendPoint(point) {
    return post(payload(point, traceSettings(), Date.now()), connection());
}

function delay(ms, signal) {
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
        }, ms);
        function abort() {
            clearTimeout(timer);
            reject(signal.reason);
        }
        signal.addEventListener('abort', abort, { once: true });
    });
}

async function replay(signal) {
    const settings = traceSettings();
    const interval = numberField('interval');
    const endpoint = connection();
    const route = [...points];
    if (!route.length) throw new Error('Draw a route first');
    for (const [index, point] of route.entries()) {
        if (index > 0) await delay(interval, signal);
        await post(payload(point, settings, Date.now()), endpoint, signal);
    }
}

function exportRoute() {
    try {
        const data = routePayload(points, traceSettings(), numberField('interval'));
        const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'gps-route.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        log('Exported ' + data.length + ' points.');
    } catch (error) {
        log(error.message);
    }
}

map.on('click', (event) => addPoint(event.latlng));
marker.on('dragend', () => addPoint(marker.getLatLng()));
byId('add').onclick = () => {
    try {
        const point = coordinates();
        addPoint(point);
        map.panTo(point);
    } catch (error) {
        log(error.message);
    }
};
byId('undo').onclick = () => {
    points.pop();
    waypoints.getLayers().at(-1)?.removeFrom(waypoints);
    setPosition(points.at(-1) ?? L.latLng(defaultPosition));
    redraw();
};
byId('clear').onclick = () => {
    points.length = 0;
    waypoints.clearLayers();
    setPosition(L.latLng(defaultPosition));
    redraw();
};
byId('fit').onclick = () => {
    if (points.length) map.fitBounds(routeLine.getBounds(), { padding: [24, 24], maxZoom: 17 });
};
byId('send-point').onclick = () => runSend('Send point', () => sendPoint(coordinates()));
byId('test').onclick = () => runSend('Test endpoint', () =>
    post(payload(L.latLng(defaultPosition), { deviceId: 'DEMO-CHECK', speed: 0 }, Date.now()), connection()));
byId('replay').onclick = () => runSend('Replay', replay, true);
byId('batch').onclick = () => runSend('Send batch', () =>
    post(routePayload(points, traceSettings(), numberField('interval')), connection()));
byId('stop').onclick = () => {
    replayController?.abort();
    updateControls();
};
byId('export').onclick = exportRoute;
byId('clear-log').onclick = () => { byId('debug').textContent = ''; };
