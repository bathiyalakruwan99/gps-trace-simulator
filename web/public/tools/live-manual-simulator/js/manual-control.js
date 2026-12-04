const ManualControl = {
    active: false,
    selectedDeviceIds: [],
    dragPaths: new Map(),
    manualStartMeta: new Map(),
    _lastSyncAt: new Map(),
    _syncThrottleMs: 150,

    init() {
        Utils.log('🖐️ Manual control module initialized');
    },

    start(selectedDeviceIds) {
        if (!Simulation.running) {
            Utils.log('❌ Start simulation before entering manual control');
            return false;
        }
        if (this.active) {
            Utils.log('⚠️ Manual control is already active');
            return false;
        }
        if (!Array.isArray(selectedDeviceIds) || selectedDeviceIds.length === 0) {
            Utils.log('❌ Select at least one device for manual control');
            return false;
        }

        this.active = true;
        this.selectedDeviceIds = [...new Set(selectedDeviceIds)];
        this.dragPaths.clear();
        this.manualStartMeta.clear();
        this._lastSyncAt.clear();

        this.selectedDeviceIds.forEach((deviceId) => {
            const device = Simulation.getDevice(deviceId);
            if (!device) return;
            Simulation.pauseDeviceForManual(deviceId);
            const startPlannedIndex = Number.isInteger(device.currentPoint?.plannedIndex)
                ? device.currentPoint.plannedIndex
                : Math.max(0, Math.min(device.currentIndex - 1, device.coordinates.length - 1));
            const seedPoint = device.currentPoint || device.coordinates[startPlannedIndex] || device.coordinates[0];
            this.manualStartMeta.set(deviceId, {
                startPoint: seedPoint ? { lat: seedPoint.lat, lng: seedPoint.lng } : null,
                startPlannedIndex,
                resumePlannedIndex: Math.max(0, Math.min(device.currentIndex, device.coordinates.length))
            });
            this.dragPaths.set(deviceId, seedPoint ? [{ lat: seedPoint.lat, lng: seedPoint.lng, apiSent: false }] : []);
        });

        MapRenderer.enableManualDrag(this.selectedDeviceIds, {
            onStart: (deviceId, latLng) => this._recordPoint(deviceId, latLng, true),
            onDrag: (deviceId, latLng) => this._recordPoint(deviceId, latLng),
            onEnd: (deviceId, latLng) => this._recordPoint(deviceId, latLng, true)
        });

        Utils.updateStatus('manual-status', 'warn', `Controlling ${this.selectedDeviceIds.length}`);
        Utils.log(`🖐️ Manual control enabled for: ${this.selectedDeviceIds.join(', ')}`);
        App.setManualControlState(true, this.selectedDeviceIds.length);
        return true;
    },

    async continue(policy) {
        if (!this.active) return;
        Utils.log(`▶️ Continuing selected devices with policy: ${policy}`);
        for (let i = 0; i < this.selectedDeviceIds.length; i += 1) {
            const deviceId = this.selectedDeviceIds[i];
            const path = this.dragPaths.get(deviceId) || [];
            const manualMeta = this.manualStartMeta.get(deviceId) || null;
            await Simulation.applyManualPath(deviceId, path, policy, manualMeta);
        }
        this._finishMode();
    },

    cancel() {
        if (!this.active) return;
        this.selectedDeviceIds.forEach((deviceId) => {
            Simulation.resumeDeviceFromManual(deviceId, 20);
        });
        Utils.log('↩️ Manual control cancelled');
        this._finishMode();
    },

    _recordPoint(deviceId, latLng, force = false) {
        const path = this.dragPaths.get(deviceId) || [];
        const nextPoint = {
            lat: Number(latLng.lat),
            lng: Number(latLng.lng),
            apiSent: false
        };
        let pushed = false;

        if (path.length === 0) {
            path.push(nextPoint);
            this.dragPaths.set(deviceId, path);
            pushed = true;
        } else {
            const previous = path[path.length - 1];
            const distance = Utils.distanceMeters(previous.lat, previous.lng, nextPoint.lat, nextPoint.lng);
            if (force || distance >= 1.5) {
                path.push(nextPoint);
                this.dragPaths.set(deviceId, path);
                pushed = true;
            }
        }

        // Always keep the dashed preview line following the mouse in real time - this is a cheap
        // polyline update, unlike the snapshot/API sync below which rebuilds the whole progress list.
        const device = Simulation.getDevice(deviceId);
        if (device) {
            MapRenderer.previewManualPath(device, this.dragPaths.get(deviceId));
        }

        if (!pushed) return;

        // Throttle the expensive path: API send + Simulation snapshot notify (which rebuilds the
        // entire device progress list's innerHTML). Without this, every mousemove during a drag
        // fired an API call and a full DOM rebuild, which is what made dragging feel laggy/broken.
        // dragstart/dragend (force=true) always sync immediately so the recorded path stays accurate.
        const now = Date.now();
        const lastSync = this._lastSyncAt.get(deviceId) || 0;
        if (force || now - lastSync >= this._syncThrottleMs) {
            this._lastSyncAt.set(deviceId, now);
            this._sendLiveManualPoint(deviceId, nextPoint);
        }
    },

    _sendLiveManualPoint(deviceId, point) {
        Simulation.recordLiveManualMovement(deviceId, {
            lat: point.lat,
            lng: point.lng,
            speed: point.speed ?? 0,
            timestamp: new Date().toISOString()
        });
        API.sendGPS(deviceId, {
            lat: point.lat,
            lng: point.lng,
            speed: point.speed ?? 0,
            timestamp: new Date().toISOString()
        }).then((result) => {
            if (result.success || result.localOnly) {
                point.apiSent = true;
            } else {
                Utils.log(`⚠️ Live manual send failed for ${deviceId}: ${result.error}`);
            }
        });
    },

    _finishMode() {
        this.active = false;
        this.selectedDeviceIds = [];
        this.dragPaths.clear();
        this.manualStartMeta.clear();
        MapRenderer.disableManualDrag();
        Utils.updateStatus('manual-status', 'good', 'Idle');
        App.setManualControlState(false, 0);
    }
};

window.ManualControl = ManualControl;
