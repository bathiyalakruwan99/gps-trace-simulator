const Simulation = {
    devices: [],
    running: false,
    paused: false,
    playbackSpeed: 1,
    geofences: [],
    geofenceRadiiMeters: [100, 200],
    geofenceStates: new Map(),
    geofenceEventsByDevice: new Map(),
    startedAtMs: null,
    _timers: new Map(),
    _nextGeofenceSeq: 1,

    init() {
        Utils.log('🏁 Simulation module initialized');
    },

    configureGeofences(geofenceConfig = {}) {
        const geofences = Array.isArray(geofenceConfig.geofences) ? geofenceConfig.geofences : [];
        const radii = Array.isArray(geofenceConfig.geofenceRadiiMeters)
            ? geofenceConfig.geofenceRadiiMeters.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0)
            : [];

        this.geofences = geofences.map((geofence, index) => ({
            id: String(geofence.id ?? `GF-${index + 1}`),
            name: String(geofence.name ?? `Geofence ${index + 1}`),
            lat: Number(geofence.lat),
            lng: Number(geofence.lng)
        })).filter((geofence) => Utils.isValidCoordinate(geofence.lat, geofence.lng));
        this.geofenceRadiiMeters = radii.length > 0 ? radii : [100, 200];
        this._nextGeofenceSeq = this.geofences.length + 1;
        this._initializeGeofenceTracking();
    },

    // Adds one geofence at runtime (e.g. clicked on the map) using the radii already configured
    // for every other geofence. Extends tracking state incrementally instead of calling
    // _initializeGeofenceTracking(), which would wipe every device's accumulated entry/exit history.
    addGeofence(point) {
        if (!Utils.isValidCoordinate(point.lat, point.lng)) return null;
        const geofence = {
            id: `map-gf-${this._nextGeofenceSeq}`,
            name: `Map Geofence ${this._nextGeofenceSeq}`,
            lat: Number(point.lat),
            lng: Number(point.lng)
        };
        this._nextGeofenceSeq += 1;
        this.geofences = [...this.geofences, geofence];

        this.devices.forEach((device) => {
            const stateByGeofence = this.geofenceStates.get(device.deviceId) || Object.create(null);
            stateByGeofence[geofence.id] = {};
            this.geofenceRadiiMeters.forEach((radius) => {
                stateByGeofence[geofence.id][radius] = {
                    inside: false,
                    insideSince: null,
                    entries: 0,
                    exits: 0,
                    totalInsideMs: 0,
                    lastDistanceMeters: null
                };
            });
            this.geofenceStates.set(device.deviceId, stateByGeofence);
            if (!this.geofenceEventsByDevice.has(device.deviceId)) this.geofenceEventsByDevice.set(device.deviceId, []);
        });

        Utils.log(`🎯 Geofence added from map: ${geofence.name} (${geofence.lat.toFixed(5)}, ${geofence.lng.toFixed(5)})`);
        this._notifySnapshot();
        return geofence;
    },

    removeGeofence(geofenceId) {
        if (!this.geofences.some((g) => g.id === geofenceId)) return false;
        this.geofences = this.geofences.filter((g) => g.id !== geofenceId);
        this.geofenceStates.forEach((stateByGeofence) => {
            delete stateByGeofence[geofenceId];
        });
        Utils.log(`🎯 Geofence removed: ${geofenceId}`);
        this._notifySnapshot();
        return true;
    },

    loadDevices(devices) {
        this.stop({ silent: true, keepStatuses: false });
        this.devices = devices.map((device) => ({
            deviceId: device.deviceId,
            coordinates: device.coordinates.map((coord) => ({ ...coord })),
            status: 'ready',
            currentIndex: 0,
            currentPoint: device.coordinates[0] ? { ...device.coordinates[0], plannedIndex: 0 } : null,
            completedPath: [],
            manualPath: [],
            transitionPath: [],
            rejoinSegments: [],
            actualPath: [],
            startedAt: null,
            lastUpdate: null,
            speedMultiplier: 1
        }));
        this.startedAtMs = null;
        this._initializeGeofenceTracking();
        MapRenderer.renderPlannedRoutes(this.devices);
        this._notifySnapshot();
    },

    setPlaybackSpeed(speed) {
        const safe = Math.max(0.1, Number(speed) || 1);
        this.playbackSpeed = safe;
        Utils.log(`🏃 Playback speed set to ${safe}x`);
        this._notifySnapshot();
    },

    // Per-device multiplier on top of the global playbackSpeed, so one vehicle can be sped up or
    // slowed down relative to the rest of the fleet without changing everyone else's pace.
    setDeviceSpeedMultiplier(deviceId, multiplier) {
        const device = this.getDevice(deviceId);
        if (!device) return false;
        device.speedMultiplier = Math.max(0.1, Number(multiplier) || 1);
        this._notifySnapshot();
        return true;
    },

    start() {
        if (this.devices.length === 0) {
            Utils.log('❌ Load data before starting simulation');
            return false;
        }

        this.stop({ silent: true, keepStatuses: false });
        this.running = true;
        this.paused = false;
        this.startedAtMs = Date.now();
        API.resetStats();
        this._initializeGeofenceTracking();

        this.devices.forEach((device) => {
            device.status = 'active';
            device.currentIndex = 0;
            device.completedPath = [];
            device.manualPath = [];
            device.transitionPath = [];
            device.rejoinSegments = [];
            device.actualPath = [];
            device.startedAt = new Date().toISOString();
            device.lastUpdate = null;
            if (device.coordinates[0]) {
                MapRenderer.updateDevicePosition(device, {
                    ...device.coordinates[0],
                    plannedIndex: 0
                }, 'Ready');
            }
            this._scheduleDevice(device.deviceId, 10);
        });

        Utils.updateStatus('sim-status', 'good', 'Running');
        Utils.log(`🚀 Simulation started for ${this.devices.length} devices`);
        this._notifySnapshot();
        return true;
    },

    pauseAll() {
        if (!this.running || this.paused) return;
        this.paused = true;
        this.devices.forEach((device) => {
            if (device.status === 'active') {
                device.status = 'paused';
            }
            this._clearTimer(device.deviceId);
        });
        Utils.updateStatus('sim-status', 'warn', 'Paused');
        Utils.log('⏸️ Simulation paused');
        this._notifySnapshot();
    },

    resumeAll() {
        if (!this.running || !this.paused) return;
        this.paused = false;
        this.devices.forEach((device) => {
            if (device.status === 'paused') {
                device.status = 'active';
                this._scheduleDevice(device.deviceId, 20);
            }
        });
        Utils.updateStatus('sim-status', 'good', 'Running');
        Utils.log('▶️ Simulation resumed');
        this._notifySnapshot();
    },

    stop(options = {}) {
        const { silent = false, keepStatuses = true } = options;
        this.running = false;
        this.paused = false;
        this._finalizeAllGeofenceSessions();
        this._timers.forEach((_, deviceId) => this._clearTimer(deviceId));

        if (!keepStatuses) {
            this.devices.forEach((device) => {
                device.status = 'ready';
                device.currentIndex = 0;
                device.completedPath = [];
                device.manualPath = [];
                device.transitionPath = [];
                device.rejoinSegments = [];
                device.actualPath = [];
            });
            this.startedAtMs = null;
        } else {
            this.devices.forEach((device) => {
                if (!['completed', 'ready'].includes(device.status)) {
                    device.status = 'stopped';
                }
            });
        }

        Utils.updateStatus('sim-status', 'bad', 'Stopped');
        if (!silent) Utils.log('⏹️ Simulation stopped');
        this._notifySnapshot();
    },

    getDevice(deviceId) {
        return this.devices.find((device) => device.deviceId === deviceId) || null;
    },

    pauseDeviceForManual(deviceId) {
        const device = this.getDevice(deviceId);
        if (!device || !this.running) return false;
        this._clearTimer(deviceId);
        device.status = 'manual';
        const point = device.currentPoint || device.coordinates[Math.max(0, device.currentIndex - 1)] || device.coordinates[0];
        if (point) {
            MapRenderer.updateDevicePosition(device, point, 'Manual control');
        }
        this._notifySnapshot();
        return true;
    },

    resumeDeviceFromManual(deviceId, delayMs = 40) {
        const device = this.getDevice(deviceId);
        if (!device || !this.running) return false;
        if (device.currentIndex >= device.coordinates.length) {
            this._completeDevice(device);
            return true;
        }
        device.status = 'active';
        this._scheduleDevice(device.deviceId, delayMs);
        this._notifySnapshot();
        return true;
    },

    pauseDevice(deviceId) {
        const device = this.getDevice(deviceId);
        if (!device || !this.running || device.status !== 'active') return false;
        this._clearTimer(deviceId);
        device.status = 'paused';
        Utils.log(`⏸️ Held: ${deviceId}`);
        this._notifySnapshot();
        return true;
    },

    resumeDevice(deviceId, delayMs = 20) {
        const device = this.getDevice(deviceId);
        if (!device || !this.running || device.status !== 'paused') return false;
        device.status = 'active';
        this._scheduleDevice(device.deviceId, delayMs);
        Utils.log(`▶️ Resumed: ${deviceId}`);
        this._notifySnapshot();
        return true;
    },

    stopDevice(deviceId) {
        const device = this.getDevice(deviceId);
        if (!device || !['active', 'paused'].includes(device.status)) return false;
        this._clearTimer(deviceId);
        this._finalizeOpenGeofenceSessionsForDevice(deviceId, device.currentPoint || null);
        device.status = 'stopped';
        Utils.log(`⏹️ Stopped: ${deviceId}`);
        this._notifySnapshot();
        return true;
    },

    getNextGeofenceForDevice(deviceId) {
        if (!this.geofences.length) return null;
        const device = this.getDevice(deviceId);
        if (!device) return null;
        const point = device.currentPoint || device.coordinates[device.currentIndex] || device.coordinates[0];
        if (!point) return null;
        const majorRadius = this.geofenceRadiiMeters[0];
        const stateByGeofence = this.geofenceStates.get(deviceId) || {};
        const candidates = this.geofences
            .filter((geofence) => !stateByGeofence[geofence.id]?.[majorRadius]?.inside)
            .map((geofence) => ({
                name: geofence.name,
                distanceMeters: Math.round(Utils.distanceMeters(point.lat, point.lng, geofence.lat, geofence.lng))
            }))
            .sort((a, b) => a.distanceMeters - b.distanceMeters);
        return candidates[0] || null;
    },

    recordLiveManualMovement(deviceId, point) {
        const device = this.getDevice(deviceId);
        if (!device) return;
        const manualPoint = {
            lat: Number(point.lat),
            lng: Number(point.lng),
            speed: Number(point.speed ?? 0),
            timestamp: point.timestamp || new Date().toISOString(),
            mode: 'manual-live',
            plannedIndex: null,
            name: 'Manual drag (live)'
        };
        device.currentPoint = manualPoint;
        device.lastUpdate = manualPoint.timestamp;
        this._trackGeofencePoint(deviceId, manualPoint, null);
        this._notifySnapshot();
    },

    async applyManualPath(deviceId, rawPath, policy = 'on-route', manualMeta = null) {
        const device = this.getDevice(deviceId);
        if (!device) return;

        const path = Utils.simplifyPath(rawPath || []);
        if (path.length > 0) {
            const now = Date.now();
            const stampedPath = path.map((point, index) => ({
                lat: Number(point.lat),
                lng: Number(point.lng),
                timestamp: new Date(now + index * 50).toISOString(),
                mode: 'manual',
                plannedIndex: null,
                name: 'Manual drag point',
                speed: point.speed ?? 0,
                apiSent: !!point.apiSent
            }));

            device.manualPath = [...device.manualPath, ...stampedPath];
            device.actualPath.push(...stampedPath);
            MapRenderer.setManualPath(device);

            for (let i = 0; i < stampedPath.length; i += 1) {
                const manualPoint = stampedPath[i];
                this._trackGeofencePoint(device.deviceId, manualPoint, manualPoint.plannedIndex);
                if (manualPoint.apiSent) continue;
                const sendResult = await API.sendGPS(device.deviceId, manualPoint);
                if (!sendResult.success && !sendResult.localOnly) {
                    Utils.log(`⚠️ Manual send failed for ${device.deviceId}: ${sendResult.error}`);
                }
            }

            const finalManualPoint = stampedPath[stampedPath.length - 1];
            const resumePlan = this._buildResumePlan(device, finalManualPoint, policy, manualMeta);

            if (resumePlan.transitionPoints.length > 0) {
                device.transitionPath.push(...resumePlan.transitionPoints);
                device.actualPath.push(...resumePlan.transitionPoints);
                MapRenderer.setTransitionPath(device);

                for (let i = 0; i < resumePlan.transitionPoints.length; i += 1) {
                    const transitionPoint = resumePlan.transitionPoints[i];
                    this._trackGeofencePoint(device.deviceId, transitionPoint, transitionPoint.plannedIndex);
                    device.currentPoint = transitionPoint;
                    device.lastUpdate = transitionPoint.timestamp;
                    MapRenderer.updateDevicePosition(device, transitionPoint, resumePlan.statusLabel);

                    const sendResult = await API.sendGPS(device.deviceId, transitionPoint);
                    if (!sendResult.success && !sendResult.localOnly) {
                        Utils.log(`⚠️ Transition send failed for ${device.deviceId}: ${sendResult.error}`);
                    }
                    if (resumePlan.transitionPoints.length > 1) {
                        await Utils.wait(15 / device.speedMultiplier);
                    }
                }
            }

            if (resumePlan.resumePoint) {
                device.currentPoint = resumePlan.resumePoint;
                MapRenderer.updateDevicePosition(device, resumePlan.resumePoint, resumePlan.statusLabel);
            }
            device.currentIndex = resumePlan.resumeIndex;
        }

        if (device.currentIndex >= device.coordinates.length) {
            this._completeDevice(device);
            return;
        }

        device.status = 'active';
        this._scheduleDevice(device.deviceId, 250);
        this._notifySnapshot();
    },

    getSnapshot() {
        const totalDevices = this.devices.length;
        const active = this.devices.filter((device) => device.status === 'active').length;
        const completed = this.devices.filter((device) => device.status === 'completed').length;
        const manual = this.devices.filter((device) => device.status === 'manual').length;
        const paused = this.devices.filter((device) => device.status === 'paused').length;
        const pointsSent = this.devices.reduce((sum, device) => sum + device.actualPath.length, 0);
        const totalCoordinates = this.devices.reduce((sum, device) => sum + device.coordinates.length, 0);
        const completedCoordinates = this.devices.reduce((sum, device) => sum + Math.min(device.currentIndex, device.coordinates.length), 0);
        const percent = totalCoordinates > 0 ? (completedCoordinates / totalCoordinates) * 100 : 0;
        let etaMs = null;
        if (this.running && this.startedAtMs && completedCoordinates > 0) {
            const elapsed = Date.now() - this.startedAtMs;
            const projectedTotal = elapsed / (completedCoordinates / totalCoordinates);
            etaMs = Math.max(0, projectedTotal - elapsed);
        }

        return {
            running: this.running,
            paused: this.paused,
            playbackSpeed: this.playbackSpeed,
            totalDevices,
            active,
            completed,
            manual,
            pausedDevices: paused,
            pointsSent,
            totalCoordinates,
            completedCoordinates,
            percent,
            etaMs,
            devices: this.devices.map((device) => ({
                deviceId: device.deviceId,
                status: device.status,
                currentIndex: device.currentIndex,
                plannedCount: device.coordinates.length,
                currentPointName: device.currentPoint?.name
                    ?? device.coordinates[Math.min(device.currentIndex, device.coordinates.length - 1)]?.name
                    ?? null,
                completedPlannedCount: device.completedPath.length,
                manualPointCount: device.manualPath.length,
                rejoinSegmentCount: device.transitionPath.length,
                actualPointCount: device.actualPath.length,
                startedAt: device.startedAt,
                lastUpdate: device.lastUpdate,
                percent: device.coordinates.length > 0 ? (Math.min(device.currentIndex, device.coordinates.length) / device.coordinates.length) * 100 : 0,
                geofence: this.getDeviceGeofenceMetrics(device.deviceId),
                nextGeofence: this.getNextGeofenceForDevice(device.deviceId),
                speedMultiplier: device.speedMultiplier
            }))
        };
    },

    getExportPayload(options = {}) {
        const includeGeofences = options.includeGeofences ?? true;
        return {
            generatedAt: new Date().toISOString(),
            localOnlyMode: App.isLocalOnly(),
            playbackSpeed: this.playbackSpeed,
            ...(includeGeofences ? { geofences: this.geofences, geofenceRadiiMeters: this.geofenceRadiiMeters } : {}),
            summary: this.getSnapshot(),
            devices: this.devices.map((device) => ({
                deviceId: device.deviceId,
                status: device.status,
                plannedPointCount: device.coordinates.length,
                completedPlannedCount: device.completedPath.length,
                manualPointCount: device.manualPath.length,
                rejoinSegmentCount: device.transitionPath.length,
                currentIndex: device.currentIndex,
                startedAt: device.startedAt,
                lastUpdate: device.lastUpdate,
                actualPath: device.actualPath.map((point, index) => ({
                    sequence: index + 1,
                    lat: point.lat,
                    lng: point.lng,
                    timestamp: point.timestamp,
                    mode: point.mode,
                    plannedIndex: point.plannedIndex,
                    speed: point.speed,
                    name: point.name
                }))
            }))
        };
    },

    _tick(deviceId) {
        const device = this.getDevice(deviceId);
        if (!device || !this.running || this.paused || device.status !== 'active') return;

        if (device.currentIndex >= device.coordinates.length) {
            this._completeDevice(device);
            return;
        }

        const coord = device.coordinates[device.currentIndex];
        const timestamp = new Date().toISOString();
        const point = {
            lat: coord.lat,
            lng: coord.lng,
            speed: coord.speed,
            timestamp,
            plannedIndex: device.currentIndex,
            mode: 'planned',
            name: coord.name
        };

        device.currentPoint = point;
        device.completedPath.push(point);
        device.actualPath.push(point);
        device.lastUpdate = timestamp;
        this._trackGeofencePoint(device.deviceId, point, device.currentIndex);

        MapRenderer.updateDevicePosition(device, point, `Planned ${device.currentIndex + 1}/${device.coordinates.length}`);
        MapRenderer.setCompletedPath(device);

        API.sendGPS(device.deviceId, point).then((result) => {
            if (!result.success && !result.localOnly) {
                Utils.log(`⚠️ API send failed for ${device.deviceId}: ${result.error}`);
            }
        });

        device.currentIndex += 1;

        if (device.currentIndex >= device.coordinates.length) {
            this._completeDevice(device);
            return;
        }

        const delayMs = Math.max(50, Number(coord.duration || 3000) / (this.playbackSpeed * device.speedMultiplier));
        this._scheduleDevice(device.deviceId, delayMs);
        this._notifySnapshot();
    },

    _connectorLabel(mode) {
        if (mode === 'rejoin') return 'Rejoin (return to drag start)';
        if (mode === 'nearest-geofence') return 'Nearest geofence';
        return 'On-route';
    },

    _findNearestGeofence(point) {
        let best = null;
        let bestDistance = Infinity;
        this.geofences.forEach((geofence) => {
            const distance = Utils.distanceMeters(point.lat, point.lng, geofence.lat, geofence.lng);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = geofence;
            }
        });
        return best;
    },

    _findGeofenceRejoinTarget(device, point, resumePathIndex) {
        const geofence = this._findNearestGeofence(point);
        if (!geofence) return null;
        const radius = this.geofenceRadiiMeters[0] ?? 100;

        const withinRadius = (index) => {
            const coord = device.coordinates[index];
            return Utils.distanceMeters(coord.lat, coord.lng, geofence.lat, geofence.lng) <= radius;
        };
        const nearestAmong = (indices) => {
            let bestIndex = null;
            let bestDistance = Infinity;
            indices.forEach((index) => {
                const coord = device.coordinates[index];
                const distance = Utils.distanceMeters(coord.lat, coord.lng, point.lat, point.lng);
                if (distance < bestDistance) {
                    bestDistance = distance;
                    bestIndex = index;
                }
            });
            return bestIndex;
        };

        const allIndices = device.coordinates.map((_, index) => index);
        let targetIndex = nearestAmong(allIndices.filter((index) => index >= resumePathIndex && withinRadius(index)));
        if (targetIndex === null) {
            targetIndex = nearestAmong(allIndices.filter(withinRadius));
        }
        if (targetIndex === null) return null;

        const target = device.coordinates[targetIndex];
        return { lat: target.lat, lng: target.lng, index: targetIndex, speed: target.speed ?? 0 };
    },

    _buildResumePlan(device, finalManualPoint, policy, manualMeta) {
        const plannedLength = device.coordinates.length;
        const resumePathIndex = Number.isInteger(manualMeta?.resumePlannedIndex)
            ? Math.max(0, Math.min(manualMeta.resumePlannedIndex, plannedLength - 1))
            : Math.max(0, Math.min(device.currentIndex, plannedLength - 1));

        const nearestIndex = Utils.findNearestCoordinateIndex(
            device.coordinates,
            finalManualPoint.lat,
            finalManualPoint.lng,
            resumePathIndex
        );
        const nearestPoint = device.coordinates[nearestIndex];

        // Rejoin undoes the excursion entirely: connect straight back to wherever manual control started.
        if (policy === 'rejoin' && manualMeta?.startPoint) {
            const startIndex = Number.isInteger(manualMeta.startPlannedIndex)
                ? Math.max(0, Math.min(manualMeta.startPlannedIndex, device.coordinates.length - 1))
                : nearestIndex;
            const startPoint = {
                lat: Number(manualMeta.startPoint.lat),
                lng: Number(manualMeta.startPoint.lng),
                plannedIndex: startIndex,
                speed: device.coordinates[startIndex]?.speed ?? 0
            };

            const transitionPoints = this._createLinearTransitionPoints(finalManualPoint, startPoint, 'rejoin', startIndex);

            device.rejoinSegments.push({
                from: { lat: finalManualPoint.lat, lng: finalManualPoint.lng },
                to: { lat: startPoint.lat, lng: startPoint.lng },
                policy: 'rejoin',
                targetIndex: startIndex,
                timestamp: new Date().toISOString()
            });

            return {
                transitionPoints,
                resumePoint: startPoint,
                resumeIndex: Math.max(0, Math.min(Math.max(resumePathIndex, startIndex), device.coordinates.length - 1)),
                statusLabel: `Rejoined at manual start (#${startIndex + 1})`
            };
        }

        // Nearest geofence targets the closest planned point that falls inside whichever geofence is
        // nearest to the drop point. Falls through to plain on-route (nearest point) when there are
        // no geofences loaded, or no planned point actually falls inside any geofence's radius.
        if (policy === 'nearest-geofence' && this.geofences.length > 0) {
            const geofenceTarget = this._findGeofenceRejoinTarget(device, finalManualPoint, resumePathIndex);
            if (geofenceTarget) {
                const targetPoint = {
                    lat: geofenceTarget.lat,
                    lng: geofenceTarget.lng,
                    plannedIndex: geofenceTarget.index,
                    speed: geofenceTarget.speed
                };
                const transitionPoints = this._createLinearTransitionPoints(finalManualPoint, targetPoint, 'nearest-geofence', geofenceTarget.index);

                device.rejoinSegments.push({
                    from: { lat: finalManualPoint.lat, lng: finalManualPoint.lng },
                    to: { lat: targetPoint.lat, lng: targetPoint.lng },
                    policy: 'nearest-geofence',
                    targetIndex: geofenceTarget.index,
                    timestamp: new Date().toISOString()
                });

                return {
                    transitionPoints,
                    resumePoint: targetPoint,
                    resumeIndex: Math.max(0, Math.min(geofenceTarget.index, device.coordinates.length - 1)),
                    statusLabel: `Nearest geofence rejoin #${geofenceTarget.index + 1}`
                };
            }
        }

        // On-route (and the nearest-geofence fallback): connect to the nearest point on the
        // remaining route, searching forward only from the current planned position.
        const targetPoint = {
            lat: nearestPoint.lat,
            lng: nearestPoint.lng,
            plannedIndex: nearestIndex,
            speed: nearestPoint.speed ?? 0
        };
        const transitionPoints = this._createLinearTransitionPoints(finalManualPoint, targetPoint, 'on-route', nearestIndex);

        device.rejoinSegments.push({
            from: { lat: finalManualPoint.lat, lng: finalManualPoint.lng },
            to: { lat: targetPoint.lat, lng: targetPoint.lng },
            policy: 'on-route',
            targetIndex: nearestIndex,
            timestamp: new Date().toISOString()
        });

        return {
            transitionPoints,
            resumePoint: targetPoint,
            resumeIndex: Math.max(0, Math.min(nearestIndex, device.coordinates.length - 1)),
            statusLabel: `On-route nearest planned #${nearestIndex + 1}`
        };
    },

    _createLinearTransitionPoints(fromPoint, toPoint, mode, targetPlannedIndex) {
        if (!fromPoint || !toPoint) return [];
        const distance = Utils.distanceMeters(fromPoint.lat, fromPoint.lng, toPoint.lat, toPoint.lng);
        const steps = Math.min(120, Math.max(1, Math.ceil(distance / 15)));
        const now = Date.now();
        const points = [];

        for (let i = 1; i <= steps; i += 1) {
            const ratio = i / steps;
            points.push({
                lat: fromPoint.lat + (toPoint.lat - fromPoint.lat) * ratio,
                lng: fromPoint.lng + (toPoint.lng - fromPoint.lng) * ratio,
                timestamp: new Date(now + i * 60).toISOString(),
                mode,
                plannedIndex: i === steps ? targetPlannedIndex : null,
                name: `${this._connectorLabel(mode)} connector point`,
                speed: toPoint.speed ?? 0
            });
        }
        return points;
    },

    _initializeGeofenceTracking() {
        this.geofenceStates = new Map();
        this.geofenceEventsByDevice = new Map();
        this.devices.forEach((device) => {
            const stateByGeofence = Object.create(null);
            this.geofences.forEach((geofence) => {
                stateByGeofence[geofence.id] = {};
                this.geofenceRadiiMeters.forEach((radius) => {
                    stateByGeofence[geofence.id][radius] = {
                        inside: false,
                        insideSince: null,
                        entries: 0,
                        exits: 0,
                        totalInsideMs: 0,
                        lastDistanceMeters: null
                    };
                });
            });
            this.geofenceStates.set(device.deviceId, stateByGeofence);
            this.geofenceEventsByDevice.set(device.deviceId, []);
        });
    },

    _trackGeofencePoint(deviceId, point, plannedIndex) {
        if (!this.geofences.length) return;
        const deviceState = this.geofenceStates.get(deviceId);
        if (!deviceState) return;
        const events = this.geofenceEventsByDevice.get(deviceId) || [];
        const timestamp = point.timestamp || new Date().toISOString();
        const timestampMs = Date.parse(timestamp);

        this.geofences.forEach((geofence) => {
            const distance = Utils.distanceMeters(point.lat, point.lng, geofence.lat, geofence.lng);
            this.geofenceRadiiMeters.forEach((radius) => {
                const radiusState = deviceState[geofence.id]?.[radius];
                if (!radiusState) return;
                const isInside = distance <= radius;
                const wasInside = radiusState.inside;
                radiusState.lastDistanceMeters = distance;

                if (!wasInside && isInside) {
                    radiusState.inside = true;
                    radiusState.insideSince = timestampMs;
                    radiusState.entries += 1;
                    events.push({
                        deviceId,
                        geofenceId: geofence.id,
                        geofenceName: geofence.name,
                        radiusMeters: radius,
                        eventType: 'entry',
                        timestamp,
                        lat: point.lat,
                        lng: point.lng,
                        distanceMeters: Number(distance.toFixed(2)),
                        plannedIndex,
                        mode: point.mode || 'planned',
                        dwellMs: ''
                    });
                } else if (wasInside && !isInside) {
                    const dwellMs = radiusState.insideSince ? Math.max(0, timestampMs - radiusState.insideSince) : 0;
                    radiusState.inside = false;
                    radiusState.insideSince = null;
                    radiusState.exits += 1;
                    radiusState.totalInsideMs += dwellMs;
                    events.push({
                        deviceId,
                        geofenceId: geofence.id,
                        geofenceName: geofence.name,
                        radiusMeters: radius,
                        eventType: 'exit',
                        timestamp,
                        lat: point.lat,
                        lng: point.lng,
                        distanceMeters: Number(distance.toFixed(2)),
                        plannedIndex,
                        mode: point.mode || 'planned',
                        dwellMs
                    });
                }
            });
        });

        this.geofenceEventsByDevice.set(deviceId, events);
    },

    _finalizeOpenGeofenceSessionsForDevice(deviceId, fallbackPoint = null) {
        if (!this.geofences.length) return;
        const stateByGeofence = this.geofenceStates.get(deviceId);
        if (!stateByGeofence) return;
        const events = this.geofenceEventsByDevice.get(deviceId) || [];
        const timestamp = new Date().toISOString();
        const timestampMs = Date.parse(timestamp);
        const point = fallbackPoint || { lat: '', lng: '' };

        this.geofences.forEach((geofence) => {
            this.geofenceRadiiMeters.forEach((radius) => {
                const radiusState = stateByGeofence[geofence.id]?.[radius];
                if (!radiusState || !radiusState.inside) return;
                const dwellMs = radiusState.insideSince ? Math.max(0, timestampMs - radiusState.insideSince) : 0;
                radiusState.inside = false;
                radiusState.insideSince = null;
                radiusState.exits += 1;
                radiusState.totalInsideMs += dwellMs;
                events.push({
                    deviceId,
                    geofenceId: geofence.id,
                    geofenceName: geofence.name,
                    radiusMeters: radius,
                    eventType: 'exit',
                    timestamp,
                    lat: point.lat,
                    lng: point.lng,
                    distanceMeters: radiusState.lastDistanceMeters !== null ? Number(radiusState.lastDistanceMeters.toFixed(2)) : '',
                    plannedIndex: fallbackPoint?.plannedIndex ?? '',
                    mode: fallbackPoint?.mode || 'finalize',
                    dwellMs,
                    closedBy: 'simulation-end'
                });
            });
        });

        this.geofenceEventsByDevice.set(deviceId, events);
    },

    _finalizeAllGeofenceSessions() {
        this.devices.forEach((device) => {
            const fallback = device.currentPoint || device.coordinates[Math.max(0, Math.min(device.currentIndex - 1, device.coordinates.length - 1))] || null;
            this._finalizeOpenGeofenceSessionsForDevice(device.deviceId, fallback);
        });
    },

    getDeviceGeofenceMetrics(deviceId) {
        const stateByGeofence = this.geofenceStates.get(deviceId);
        if (!stateByGeofence || !this.geofences.length) return {};
        const metrics = {};
        this.geofenceRadiiMeters.forEach((radius) => {
            let insideCount = 0;
            let entries = 0;
            let exits = 0;
            let totalInsideMs = 0;
            const activeGeofences = [];
            this.geofences.forEach((geofence) => {
                const radiusState = stateByGeofence[geofence.id]?.[radius];
                if (!radiusState) return;
                if (radiusState.inside) {
                    insideCount += 1;
                    activeGeofences.push({
                        id: geofence.id,
                        name: geofence.name,
                        distanceMeters: radiusState.lastDistanceMeters
                    });
                }
                entries += radiusState.entries || 0;
                exits += radiusState.exits || 0;
                totalInsideMs += radiusState.totalInsideMs || 0;
            });
            activeGeofences.sort((a, b) => (a.distanceMeters || Number.MAX_SAFE_INTEGER) - (b.distanceMeters || Number.MAX_SAFE_INTEGER));
            metrics[radius] = {
                insideCount,
                entries,
                exits,
                totalInsideMs,
                activeGeofences
            };
        });
        return metrics;
    },

    getGeofenceConfig() {
        return {
            geofences: this.geofences.map((geofence) => ({ ...geofence })),
            geofenceRadiiMeters: [...this.geofenceRadiiMeters]
        };
    },

    getGeofenceEventsForDevice(deviceId) {
        return this.geofenceEventsByDevice.get(deviceId) || [];
    },

    getCombinedGeofenceEvents() {
        const events = [];
        this.devices.forEach((device) => {
            events.push(...this.getGeofenceEventsForDevice(device.deviceId));
        });
        return events;
    },

    buildGeofenceCsv(events) {
        const header = [
            'deviceId',
            'geofenceId',
            'geofenceName',
            'radiusMeters',
            'eventType',
            'timestamp',
            'lat',
            'lng',
            'distanceMeters',
            'plannedIndex',
            'mode',
            'dwellMs',
            'closedBy'
        ];
        const rows = [header.join(',')];
        events.forEach((event) => {
            rows.push([
                event.deviceId,
                event.geofenceId,
                event.geofenceName,
                event.radiusMeters,
                event.eventType,
                event.timestamp,
                event.lat,
                event.lng,
                event.distanceMeters,
                event.plannedIndex,
                event.mode,
                event.dwellMs,
                event.closedBy || ''
            ].map((value) => this._toCsvValue(value)).join(','));
        });
        return rows.join('\n');
    },

    _toCsvValue(value) {
        if (value === null || value === undefined) return '';
        const text = String(value);
        if (/[,"\n]/.test(text)) {
            return `"${text.replace(/"/g, '""')}"`;
        }
        return text;
    },

    _completeDevice(device) {
        this._clearTimer(device.deviceId);
        this._finalizeOpenGeofenceSessionsForDevice(device.deviceId, device.currentPoint || null);
        device.status = 'completed';
        const finalPoint = device.currentPoint || device.coordinates[Math.max(0, device.coordinates.length - 1)];
        if (finalPoint) {
            MapRenderer.updateDevicePosition(device, finalPoint, 'Completed');
        }
        Utils.log(`✅ Device completed: ${device.deviceId}`);

        const unfinished = this.devices.some((entry) => ['active', 'manual', 'paused'].includes(entry.status));
        if (!unfinished && this.running) {
            this.running = false;
            this.paused = false;
            Utils.updateStatus('sim-status', 'good', 'Completed');
            Utils.log('🎉 All devices completed');
        }

        this._notifySnapshot();
    },

    _scheduleDevice(deviceId, delayMs) {
        this._clearTimer(deviceId);
        const timer = setTimeout(() => this._tick(deviceId), Math.max(10, delayMs));
        this._timers.set(deviceId, timer);
    },

    _clearTimer(deviceId) {
        const timer = this._timers.get(deviceId);
        if (timer) clearTimeout(timer);
        this._timers.delete(deviceId);
    },

    _notifySnapshot() {
        if (window.App && typeof App.updateSimulationSnapshot === 'function') {
            App.updateSimulationSnapshot(this.getSnapshot());
        }
    }
};

window.Simulation = Simulation;
