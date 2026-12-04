const MapRenderer = {
    map: null,
    showPlanned: true,
    devices: new Map(),
    visualDeviceIds: new Set(),
    geofenceLayers: [],
    _dragBindings: new Map(),

    init() {
        try {
            this.map = L.map('map', {
                center: [37.77, -122.43],
                preferCanvas: true,
                zoom: 9
            });

            L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
                crossOrigin: true
            }).addTo(this.map);

            this._createLegend();
            Utils.updateStatus('map-status', 'good', 'Ready');
            Utils.log('🗺️ Map initialized');
        } catch (error) {
            Utils.updateStatus('map-status', 'bad', 'Failed');
            Utils.log(`❌ Map init failed: ${error.message}`);
        }
    },

    clearAll() {
        this.disableManualDrag();
        this.devices.forEach((layers) => {
            if (layers.marker) this.map.removeLayer(layers.marker);
            if (layers.planned) this.map.removeLayer(layers.planned);
            if (layers.completed) this.map.removeLayer(layers.completed);
            if (layers.manual) this.map.removeLayer(layers.manual);
            if (layers.transition) this.map.removeLayer(layers.transition);
        });
        this.devices.clear();
        this.visualDeviceIds = new Set();
        this.clearGeofences();
    },

    renderPlannedRoutes(devices) {
        this.clearAll();
        devices.forEach((device) => {
            this.ensureDeviceLayers(device);
            const layers = this.devices.get(device.deviceId);
            const route = device.coordinates.map((coord) => [coord.lat, coord.lng]);
            layers.planned.setLatLngs(route);
            layers.marker.setLatLng(route[0]);
            layers.marker.bindTooltip(Utils.escapeHtml(device.deviceId), { permanent: false, direction: 'top' });
        });
        this.fitToDevices();
    },

    ensureDeviceLayers(device) {
        if (this.devices.has(device.deviceId)) return this.devices.get(device.deviceId);

        const first = device.coordinates[0];
        const color = this._deviceColor(device.deviceId);
        const marker = L.marker([first.lat, first.lng], {
            icon: this._buildArrowIcon(color, 0),
            draggable: false
        }).addTo(this.map);

        const planned = L.polyline([], {
            color: '#334155',
            weight: 3,
            opacity: 0.75,
            dashArray: '8 6'
        }).addTo(this.map);

        const completed = L.polyline([], {
            color: '#16a34a',
            weight: 4,
            opacity: 0.95
        }).addTo(this.map);

        const manual = L.polyline([], {
            color: '#f97316',
            weight: 4,
            opacity: 0.95
        }).addTo(this.map);

        const transition = L.polyline([], {
            color: '#7c3aed',
            weight: 3,
            opacity: 0.9,
            dashArray: '5 6'
        }).addTo(this.map);

        const layers = {
            marker,
            planned,
            completed,
            manual,
            transition,
            color,
            lastPoint: { lat: first.lat, lng: first.lng }
        };

        this.devices.set(device.deviceId, layers);
        this._applyVisibilityForDevice(device.deviceId);
        return layers;
    },

    updateDevicePosition(device, point, statusLabel) {
        const layers = this.ensureDeviceLayers(device);
        const current = { lat: point.lat, lng: point.lng };
        const bearing = Utils.bearingDegrees(layers.lastPoint, current);
        layers.marker.setIcon(this._buildArrowIcon(layers.color, bearing));
        layers.marker.setLatLng([point.lat, point.lng]);
        layers.marker.bindPopup(`
            <div style="min-width:210px">
                <strong>${Utils.escapeHtml(device.deviceId)}</strong><br>
                Status: ${statusLabel}<br>
                Lat/Lng: ${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}<br>
                Planned index: ${point.plannedIndex !== undefined && point.plannedIndex !== null ? point.plannedIndex + 1 : '-'}<br>
                Speed: ${Number(point.speed || 0).toFixed(1)} km/h
            </div>
        `);
        layers.lastPoint = current;
        layers.lastBearing = bearing;
    },

    setCompletedPath(device) {
        const layers = this.ensureDeviceLayers(device);
        const completedPoints = (device.completedPath || []).map((point) => [point.lat, point.lng]);
        layers.completed.setLatLngs(completedPoints);
    },

    setManualPath(device, previewPoints = null) {
        const layers = this.ensureDeviceLayers(device);
        const points = previewPoints || device.manualPath || [];
        layers.manual.setLatLngs(points.map((point) => [point.lat, point.lng]));
    },

    previewManualPath(device, livePath) {
        const base = Array.isArray(device.manualPath) ? device.manualPath : [];
        const preview = [...base, ...(livePath || [])];
        this.setManualPath(device, preview);
    },

    setTransitionPath(device, points = null) {
        const layers = this.ensureDeviceLayers(device);
        const transitionPoints = points || device.transitionPath || [];
        layers.transition.setLatLngs(transitionPoints.map((point) => [point.lat, point.lng]));
    },

    togglePlannedRoutes() {
        this.showPlanned = !this.showPlanned;
        this.devices.forEach((_, deviceId) => this._applyVisibilityForDevice(deviceId));
        return this.showPlanned;
    },

    fitToDevices() {
        if (!this.map || this.devices.size === 0) return;
        const all = [];
        this.devices.forEach((layers, deviceId) => {
            if (!this.visualDeviceIds.has(deviceId)) return;
            const route = layers.planned.getLatLngs() || [];
            route.forEach((pt) => all.push(pt));
            if (layers.marker) all.push(layers.marker.getLatLng());
        });
        if (all.length === 0) return;
        const bounds = L.latLngBounds(all);
        this.map.fitBounds(bounds.pad(0.12));
    },

    enableManualDrag(deviceIds, handlers) {
        this.disableManualDrag();
        this.ensureDevicesVisible(deviceIds);
        deviceIds.forEach((deviceId) => {
            const layers = this.devices.get(deviceId);
            if (!layers || !layers.marker || !layers.marker.dragging) return;

            const startHandler = () => {
                const latLng = layers.marker.getLatLng();
                handlers?.onStart?.(deviceId, latLng);
            };
            const dragHandler = () => {
                const latLng = layers.marker.getLatLng();
                handlers?.onDrag?.(deviceId, latLng);
            };
            const endHandler = () => {
                const latLng = layers.marker.getLatLng();
                handlers?.onEnd?.(deviceId, latLng);
            };

            layers.marker.dragging.enable();
            layers.marker.on('dragstart', startHandler);
            layers.marker.on('drag', dragHandler);
            layers.marker.on('dragend', endHandler);
            layers.marker.bindTooltip('Manual drag enabled', {
                permanent: false,
                direction: 'top',
                className: 'manual-tip'
            }).openTooltip();

            this._dragBindings.set(deviceId, { startHandler, dragHandler, endHandler });
        });
    },

    disableManualDrag() {
        this._dragBindings.forEach((binding, deviceId) => {
            const layers = this.devices.get(deviceId);
            if (!layers || !layers.marker || !layers.marker.dragging) return;
            layers.marker.dragging.disable();
            layers.marker.off('dragstart', binding.startHandler);
            layers.marker.off('drag', binding.dragHandler);
            layers.marker.off('dragend', binding.endHandler);
            layers.marker.closeTooltip();
        });
        this._dragBindings.clear();
    },

    setVisualizedDevices(deviceIds) {
        this.visualDeviceIds = new Set(deviceIds || []);
        this.devices.forEach((_, deviceId) => this._applyVisibilityForDevice(deviceId));
        this.fitToDevices();
    },

    clearGeofences() {
        this.geofenceLayers.forEach((layer) => {
            if (this.map && this.map.hasLayer(layer)) {
                this.map.removeLayer(layer);
            }
        });
        this.geofenceLayers = [];
    },

    renderGeofences(geofenceConfig) {
        this.clearGeofences();
        if (!this.map) return;
        if (!geofenceConfig || !Array.isArray(geofenceConfig.geofences) || geofenceConfig.geofences.length === 0) return;
        const radii = Array.isArray(geofenceConfig.geofenceRadiiMeters) && geofenceConfig.geofenceRadiiMeters.length > 0
            ? [...geofenceConfig.geofenceRadiiMeters].sort((a, b) => b - a)
            : [100, 200];

        geofenceConfig.geofences.forEach((geofence) => {
            radii.forEach((radius) => {
                const circle = L.circle([geofence.lat, geofence.lng], {
                    radius,
                    color: '#16a34a',
                    fillColor: '#22c55e',
                    opacity: 0.75,
                    fillOpacity: 0.12,
                    weight: 2
                }).addTo(this.map);
                circle.bindTooltip(`🎯 ${Utils.escapeHtml(geofence.name)} (${radius}m)`, { direction: 'top' });
                this.geofenceLayers.push(circle);
            });
            const center = L.circleMarker([geofence.lat, geofence.lng], {
                radius: 4,
                color: '#8b5cf6',
                weight: 2,
                fillColor: '#f0abfc',
                fillOpacity: 0.9
            }).addTo(this.map);
            center.bindTooltip(`🎯 ${Utils.escapeHtml(geofence.name)}`, { direction: 'top' });
            this.geofenceLayers.push(center);
        });
    },

    ensureDevicesVisible(deviceIds) {
        let changed = false;
        (deviceIds || []).forEach((deviceId) => {
            if (!this.visualDeviceIds.has(deviceId)) {
                this.visualDeviceIds.add(deviceId);
                changed = true;
            }
        });
        if (changed) {
            this.devices.forEach((_, deviceId) => this._applyVisibilityForDevice(deviceId));
            if (window.App && typeof App.syncVisualSelectionFromMap === 'function') {
                App.syncVisualSelectionFromMap([...this.visualDeviceIds]);
            }
            this.fitToDevices();
        }
    },

    async exportMapAsPng(fileName) {
        if (!this.map) throw new Error('Map is unavailable');
        const container = this.map.getContainer();
        const rect = container.getBoundingClientRect();
        const canvas = document.createElement('canvas');
        canvas.width = container.clientWidth;
        canvas.height = container.clientHeight;
        if (!canvas.width || !canvas.height) throw new Error('Map has no visible area');
        const context = canvas.getContext('2d');

        const drawMap = (includeTiles) => {
            context.fillStyle = '#e6edf3';
            context.fillRect(0, 0, canvas.width, canvas.height);
            const selector = includeTiles ? '.leaflet-tile-loaded, .leaflet-overlay-pane canvas' : '.leaflet-overlay-pane canvas';
            container.querySelectorAll(selector).forEach((element) => {
                const bounds = element.getBoundingClientRect();
                if (bounds.width && bounds.height) {
                    context.drawImage(element, bounds.left - rect.left, bounds.top - rect.top, bounds.width, bounds.height);
                }
            });
            this.devices.forEach(({ marker, color, lastBearing = 0 }) => {
                if (!this.map.hasLayer(marker)) return;
                const { x, y } = this.map.latLngToContainerPoint(marker.getLatLng());
                context.save();
                context.translate(x, y);
                context.rotate(lastBearing * Math.PI / 180);
                context.fillStyle = color;
                context.beginPath();
                context.arc(0, 0, 13, 0, Math.PI * 2);
                context.fill();
                context.fillStyle = '#fff';
                context.beginPath();
                context.moveTo(0, -8);
                context.lineTo(6, 5);
                context.lineTo(-6, 5);
                context.closePath();
                context.fill();
                context.restore();
            });

            if (includeTiles && container.querySelector('.leaflet-tile-loaded')) {
                const label = '© OpenStreetMap contributors';
                context.font = '12px sans-serif';
                const width = context.measureText(label).width;
                context.fillStyle = '#fff';
                context.fillRect(canvas.width - width - 12, canvas.height - 20, width + 12, 20);
                context.fillStyle = '#17283e';
                context.fillText(label, canvas.width - width - 6, canvas.height - 6);
            }
        };

        drawMap(true);
        let blob;
        try {
            blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        } catch (error) {
            if (error.name !== 'SecurityError') throw error;
            canvas.width = container.clientWidth;
            drawMap(false);
            blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        }
        if (!blob) throw new Error('Could not encode the map image');
        Utils.downloadBlob(fileName, blob);
    },

    _buildArrowIcon(color, bearing) {
        return L.divIcon({
            className: '',
            html: `<div class="marker-arrow" style="background:${color};transform:rotate(${bearing.toFixed(1)}deg);">▲</div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14]
        });
    },

    _deviceColor(deviceId) {
        let hash = 0;
        for (let i = 0; i < deviceId.length; i += 1) {
            hash = deviceId.charCodeAt(i) + ((hash << 5) - hash);
        }
        const hue = Math.abs(hash) % 360;
        return `hsl(${hue}, 74%, 46%)`;
    },

    _setLayerVisibility(layer, visible) {
        if (!layer) return;
        if (visible) {
            if (!this.map.hasLayer(layer)) this.map.addLayer(layer);
        } else if (this.map.hasLayer(layer)) {
            this.map.removeLayer(layer);
        }
    },

    _applyVisibilityForDevice(deviceId) {
        const layers = this.devices.get(deviceId);
        if (!layers) return;
        const isVisible = this.visualDeviceIds.has(deviceId);

        this._setLayerVisibility(layers.marker, isVisible);
        this._setLayerVisibility(layers.completed, isVisible);
        this._setLayerVisibility(layers.manual, isVisible);
        this._setLayerVisibility(layers.transition, isVisible);
        this._setLayerVisibility(layers.planned, isVisible && this.showPlanned);
    },

    _createLegend() {
        const legend = L.control({ position: 'bottomleft' });
        legend.onAdd = () => {
            const div = L.DomUtil.create('div');
            div.style.background = 'rgba(255,255,255,0.95)';
            div.style.padding = '8px';
            div.style.borderRadius = '8px';
            div.style.border = '1px solid #dbe2ea';
            div.style.fontSize = '12px';
            div.innerHTML = `
                <strong>Path Legend</strong><br>
                <span style="display:inline-block;width:12px;height:3px;background:#334155;vertical-align:middle;margin-right:5px"></span> Planned<br>
                <span style="display:inline-block;width:12px;height:3px;background:#16a34a;vertical-align:middle;margin-right:5px"></span> Completed<br>
                <span style="display:inline-block;width:12px;height:3px;background:#f97316;vertical-align:middle;margin-right:5px"></span> Manual Drag<br>
                <span style="display:inline-block;width:12px;height:3px;background:#7c3aed;vertical-align:middle;margin-right:5px"></span> Rejoin / Return Connector
            `;
            return div;
        };
        legend.addTo(this.map);
    }
};

window.MapRenderer = MapRenderer;
