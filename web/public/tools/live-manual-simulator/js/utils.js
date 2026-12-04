const Utils = {
    _logEntries: [],
    _maxLogEntries: 1200,
    _debugEl: null,

    init() {
        this._debugEl = document.getElementById('debugLog');
        this.log('🔧 Utils initialized');
    },

    log(message, level = 'info') {
        const timestamp = new Date().toLocaleTimeString('en-US', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const line = `[${timestamp}] ${message}`;
        this._logEntries.push({ timestamp, message, level, line });
        if (this._logEntries.length > this._maxLogEntries) {
            this._logEntries = this._logEntries.slice(-this._maxLogEntries);
        }

        if (this._debugEl) {
            this._debugEl.textContent += `${line}\n`;
            this._debugEl.scrollTop = this._debugEl.scrollHeight;
        }
        console.log(line);
    },

    clearLog() {
        this._logEntries = [];
        if (this._debugEl) this._debugEl.textContent = '';
    },

    exportLog() {
        const content = this._logEntries.map((entry) => entry.line).join('\n');
        const fileName = `gps-live-manual-simulator-log-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.txt`;
        this.downloadBlob(fileName, new Blob([content], { type: 'text/plain;charset=utf-8' }));
    },

    updateStatus(id, status, text) {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('status-good', 'status-bad', 'status-warn');
        el.classList.add(`status-${status}`);
        const icon = status === 'good' ? '✅' : status === 'bad' ? '❌' : '⏳';
        el.textContent = `${icon} ${text}`;
    },

    parseJson(text) {
        try {
            return { ok: true, data: JSON.parse(text) };
        } catch (error) {
            return { ok: false, error: error.message };
        }
    },

    normalizeInputData(rawData) {
        let sourceDevices = [];

        if (Array.isArray(rawData)) {
            sourceDevices = rawData;
        } else if (rawData && typeof rawData === 'object' && Array.isArray(rawData.devices)) {
            sourceDevices = rawData.devices;
        } else if (rawData && typeof rawData === 'object' && Array.isArray(rawData.coordinates)) {
            sourceDevices = [rawData];
        } else {
            throw new Error('Expected JSON array of devices or object with devices[]');
        }

        if (sourceDevices.length === 0) {
            throw new Error('No devices found in JSON input');
        }

        const seenIds = new Set();
        const normalizedDevices = sourceDevices.map((device, index) => {
            const deviceId = String(
                device.deviceId ??
                device.device_id ??
                device.imei ??
                device.id ??
                `DEVICE-${index + 1}`
            ).trim();

            if (!deviceId || seenIds.has(deviceId)) {
                throw new Error('Device IDs must be nonempty and unique');
            }
            seenIds.add(deviceId);

            const coordSource = Array.isArray(device.coordinates)
                ? device.coordinates
                : Array.isArray(device.gps)
                    ? device.gps
                    : [];

            if (coordSource.length === 0) {
                throw new Error(`Device "${deviceId}" has no coordinates`);
            }

            const coordinates = coordSource.map((coord, coordIndex) => {
                const lat = Number(coord.lat ?? coord.latitude);
                const lng = Number(coord.lng ?? coord.lon ?? coord.longitude);
                const duration = Math.max(50, Number(coord.duration ?? 3000));
                const speed = Number(coord.speed ?? 35);
                const name = String(coord.name ?? `Point ${coordIndex + 1}`);

                if (!this.isValidCoordinate(lat, lng)) {
                    throw new Error(`Device "${deviceId}" has invalid coordinate at index ${coordIndex}`);
                }

                if (!Number.isFinite(duration) || !Number.isFinite(speed) || speed < 0) {
                    throw new Error(`Device "${deviceId}" has invalid duration or speed at index ${coordIndex}`);
                }
                return { lat, lng, duration, speed, name };
            });

            return {
                deviceId,
                coordinates
            };
        });

        return normalizedDevices;
    },

    isValidCoordinate(lat, lng) {
        return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    },

    distanceMeters(lat1, lng1, lat2, lng2) {
        const R = 6371000;
        const dLat = this.toRadians(lat2 - lat1);
        const dLng = this.toRadians(lng2 - lng1);
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(this.toRadians(lat1)) * Math.cos(this.toRadians(lat2)) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    },

    toRadians(value) {
        return (value * Math.PI) / 180;
    },

    bearingDegrees(from, to) {
        if (!from || !to) return 0;
        const lat1 = this.toRadians(from.lat);
        const lat2 = this.toRadians(to.lat);
        const dLon = this.toRadians(to.lng - from.lng);
        const y = Math.sin(dLon) * Math.cos(lat2);
        const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        const bearing = (Math.atan2(y, x) * 180) / Math.PI;
        return (bearing + 360) % 360;
    },

    findNearestCoordinateIndex(coordinates, lat, lng, startIndex = 0) {
        let nearestIndex = Math.min(Math.max(startIndex, 0), coordinates.length - 1);
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (let i = nearestIndex; i < coordinates.length; i += 1) {
            const point = coordinates[i];
            const distance = this.distanceMeters(lat, lng, point.lat, point.lng);
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearestIndex = i;
            }
        }
        return nearestIndex;
    },

    simplifyPath(path, thresholdMeters = 2) {
        if (!Array.isArray(path) || path.length <= 1) return path || [];
        const reduced = [path[0]];
        for (let i = 1; i < path.length; i += 1) {
            const current = path[i];
            const previous = reduced[reduced.length - 1];
            const distance = this.distanceMeters(previous.lat, previous.lng, current.lat, current.lng);
            if (distance >= thresholdMeters || i === path.length - 1) {
                reduced.push(current);
            }
        }
        return reduced;
    },

    formatDuration(ms) {
        const safe = Math.max(0, Number(ms) || 0);
        const totalSeconds = Math.floor(safe / 1000);
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
        if (minutes > 0) return `${minutes}m ${seconds}s`;
        return `${seconds}s`;
    },

    formatNumber(value) {
        return new Intl.NumberFormat().format(value);
    },

    wait(ms) {
        return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
    },

    downloadBlob(fileName, blob) {
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    },

    escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, (character) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[character]);
    }
};

window.Utils = Utils;
