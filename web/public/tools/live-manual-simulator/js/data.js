const DataManager = {
    _devices: [],
    _geofences: [],
    _geofenceRadiiMeters: [100, 200],

    init() {
        Utils.log('📦 Data manager initialized');
    },

    getDevices() {
        return this._devices.map((device) => ({
            deviceId: device.deviceId,
            coordinates: device.coordinates.map((coord) => ({ ...coord }))
        }));
    },

    getGeofenceConfig() {
        return {
            geofences: this._geofences.map((geofence) => ({ ...geofence })),
            geofenceRadiiMeters: [...this._geofenceRadiiMeters]
        };
    },

    async loadSample() {
        try {
            const response = await fetch('data/sample.json');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            this.processRawData(data, 'sample.json');
        } catch (error) {
            Utils.log(`❌ Failed to load sample data: ${error.message}`);
        }
    },

    async handleFileUpload(file) {
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = Utils.parseJson(text);
            if (!parsed.ok) {
                Utils.log(`❌ Invalid JSON file: ${parsed.error}`);
                return;
            }
            this.processRawData(parsed.data, file.name);
        } catch (error) {
            Utils.log(`❌ Failed to read uploaded file: ${error.message}`);
        }
    },

    parseTextareaData() {
        const text = (document.getElementById('jsonInput')?.value || '').trim();
        if (!text) {
            Utils.log('❌ Paste JSON first');
            return;
        }
        const parsed = Utils.parseJson(text);
        if (!parsed.ok) {
            Utils.log(`❌ Invalid JSON input: ${parsed.error}`);
            return;
        }
        this.processRawData(parsed.data, 'manual-input');
    },

    processRawData(rawData, sourceLabel = 'input') {
        try {
            const normalized = Utils.normalizeInputData(rawData);
            const geofenceConfig = this._extractGeofenceConfig(rawData);
            this._devices = normalized;
            this._geofences = geofenceConfig.geofences;
            this._geofenceRadiiMeters = geofenceConfig.geofenceRadiiMeters;

            const coordinateCount = this._devices.reduce((sum, device) => sum + device.coordinates.length, 0);
            const plannedDurationMs = this._devices.reduce(
                (max, device) => Math.max(max, device.coordinates.reduce((sum, coord) => sum + (coord.duration || 0), 0)),
                0
            );

            Utils.updateStatus('data-status', 'good', `${this._devices.length} devices`);
            Utils.log(`✅ Loaded ${this._devices.length} devices (${coordinateCount} planned points) from ${sourceLabel}`);
            Utils.log(`🎯 Geofences: ${this._geofences.length} | Radii: ${this._geofenceRadiiMeters.join(', ')}m`);

            const dataInfo = document.getElementById('dataInfo');
            if (dataInfo) {
                dataInfo.classList.remove('hidden');
                dataInfo.innerHTML = `
                    <strong>Data Summary</strong><br>
                    Devices: ${Utils.formatNumber(this._devices.length)}<br>
                    Planned points: ${Utils.formatNumber(coordinateCount)}<br>
                    Longest planned route: ${Utils.formatDuration(plannedDurationMs)}<br>
                    Geofences: ${Utils.formatNumber(this._geofences.length)}
                `;
            }

            if (window.App && typeof App.onDataLoaded === 'function') {
                App.onDataLoaded(this.getDevices(), this.getGeofenceConfig());
            }
        } catch (error) {
            Utils.updateStatus('data-status', 'bad', 'Invalid');
            Utils.log(`❌ Data processing failed: ${error.message}`);
        }
    },

    _extractGeofenceConfig(rawData) {
        const config = {
            geofences: [],
            geofenceRadiiMeters: [100, 200]
        };

        if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
            return config;
        }

        const rawGeofences = Array.isArray(rawData.geofences) ? rawData.geofences : [];
        config.geofences = rawGeofences
            .map((geofence, index) => ({
                id: String(geofence.id ?? `GF-${index + 1}`),
                name: String(geofence.name ?? `Geofence ${index + 1}`),
                lat: Number(geofence.lat ?? geofence.latitude),
                lng: Number(geofence.lng ?? geofence.lon ?? geofence.longitude)
            }))
            .filter((geofence) => Utils.isValidCoordinate(geofence.lat, geofence.lng));

        const radii = Array.isArray(rawData.geofenceRadiiMeters)
            ? rawData.geofenceRadiiMeters.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0)
            : [];
        config.geofenceRadiiMeters = radii.length > 0 ? radii : [100, 200];
        return config;
    }
};

window.DataManager = DataManager;
