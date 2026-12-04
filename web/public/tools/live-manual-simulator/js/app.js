const App = {
    _snapshotTimer: null,
    _expandedLogDeviceIds: new Set(),
    _addGeofenceMode: false,

    init() {
        Utils.init();
        MapRenderer.init();
        API.init();
        DataManager.init();
        Simulation.init();
        ManualControl.init();
        this.bindEvents();
        this.updateSimulationSnapshot(Simulation.getSnapshot());
        Utils.log('🚀 GPS Live Manual Simulator ready');
    },

    bindEvents() {
        document.getElementById('setTokenBtn').addEventListener('click', () => API.setTokenFromInput());
        document.getElementById('inspectTokenBtn').addEventListener('click', () => API.inspectToken());

        document.getElementById('loadSampleBtn').addEventListener('click', () => DataManager.loadSample());
        document.getElementById('uploadBtn').addEventListener('click', () => document.getElementById('fileInput').click());
        document.getElementById('fileInput').addEventListener('change', (event) => {
            const file = event.target.files?.[0];
            DataManager.handleFileUpload(file);
            event.target.value = '';
        });
        document.getElementById('parseBtn').addEventListener('click', () => DataManager.parseTextareaData());

        document.getElementById('startBtn').addEventListener('click', () => {
            if (Simulation.start()) this._setSimulationButtons('running');
        });
        document.getElementById('pauseBtn').addEventListener('click', () => {
            Simulation.pauseAll();
            this._setSimulationButtons('paused');
        });
        document.getElementById('resumeBtn').addEventListener('click', () => {
            Simulation.resumeAll();
            this._setSimulationButtons('running');
        });
        document.getElementById('stopBtn').addEventListener('click', () => {
            Simulation.stop();
            ManualControl.cancel();
            this._setSimulationButtons('stopped');
        });
        document.getElementById('playbackSpeed').addEventListener('input', (event) => {
            Simulation.setPlaybackSpeed(event.target.value);
        });

        document.getElementById('selectAllVisualBtn').addEventListener('click', () => this._setAllVisualSelections(true));
        document.getElementById('clearVisualSelectionBtn').addEventListener('click', () => this._setAllVisualSelections(false));
        document.getElementById('visualDeviceList').addEventListener('change', (event) => {
            if (event.target && event.target.classList.contains('visual-device-checkbox')) {
                this.applyVisualizationSelection();
            }
        });

        document.getElementById('selectAllManualBtn').addEventListener('click', () => this._setAllManualSelections(true));
        document.getElementById('clearManualSelectionBtn').addEventListener('click', () => this._setAllManualSelections(false));
        document.getElementById('takeManualBtn').addEventListener('click', () => {
            let selected = this.getSelectedManualDeviceIds();
            if (selected.length === 0) {
                selected = this.getSelectedVisualDeviceIds();
                if (selected.length > 0) {
                    this._setManualSelections(selected);
                    Utils.log('🖐️ No manual devices selected, using current visualization selection');
                }
            }
            ManualControl.start(selected);
        });
        document.getElementById('continueManualBtn').addEventListener('click', () => {
            ManualControl.continue(this.getManualPolicy());
        });
        document.getElementById('cancelManualBtn').addEventListener('click', () => {
            ManualControl.cancel();
        });

        document.getElementById('exportJsonBtn').addEventListener('click', () => ExportManager.exportActualPathJson());
        document.getElementById('exportPngBtn').addEventListener('click', () => ExportManager.exportMapPng());
        document.getElementById('downloadVehicleGeofenceBtn').addEventListener('click', () => this.downloadVehicleGeofenceReport());
        document.getElementById('downloadCombinedGeofenceBtn').addEventListener('click', () => this.downloadCombinedGeofenceReport());

        document.getElementById('addGeofenceBtn').addEventListener('click', () => {
            this._addGeofenceMode = !this._addGeofenceMode;
            this._updateAddGeofenceButton();
        });
        MapRenderer.map?.on('click', (event) => {
            if (!this._addGeofenceMode) return;
            const geofence = Simulation.addGeofence({ lat: event.latlng.lat, lng: event.latlng.lng });
            if (geofence) {
                MapRenderer.renderGeofences(Simulation.getGeofenceConfig());
                this.updateGeofencePanel();
            }
        });
        document.getElementById('geofenceList').addEventListener('click', (event) => {
            const removeBtn = event.target.closest('[data-action="remove-geofence"]');
            if (!removeBtn) return;
            if (Simulation.removeGeofence(removeBtn.dataset.geofenceId)) {
                MapRenderer.renderGeofences(Simulation.getGeofenceConfig());
                this.updateGeofencePanel();
            }
        });

        document.getElementById('clearLogBtn').addEventListener('click', () => Utils.clearLog());
        document.getElementById('downloadLogBtn').addEventListener('click', () => Utils.exportLog());

        document.getElementById('deviceProgressList').addEventListener('click', (event) => {
            const actionBtn = event.target.closest('[data-action]');
            if (!actionBtn) return;
            const deviceId = actionBtn.dataset.deviceId;
            const action = actionBtn.dataset.action;
            if (action === 'hold') Simulation.pauseDevice(deviceId);
            else if (action === 'resume') Simulation.resumeDevice(deviceId);
            else if (action === 'stop') Simulation.stopDevice(deviceId);
            else if (action === 'speed-down' || action === 'speed-up') {
                const device = Simulation.getDevice(deviceId);
                if (!device) return;
                const step = action === 'speed-up' ? 0.5 : -0.5;
                const next = Math.max(0.1, Math.min(10, Math.round((device.speedMultiplier + step) * 10) / 10));
                Simulation.setDeviceSpeedMultiplier(deviceId, next);
            }
        });

        document.getElementById('fitBtn').addEventListener('click', () => MapRenderer.fitToDevices());
        document.getElementById('togglePlannedBtn').addEventListener('click', () => {
            const visible = MapRenderer.togglePlannedRoutes();
            document.getElementById('togglePlannedBtn').textContent = visible ? 'Hide Planned' : 'Show Planned';
        });

        if (this._snapshotTimer) clearInterval(this._snapshotTimer);
        this._snapshotTimer = setInterval(() => {
            this.updateSimulationSnapshot(Simulation.getSnapshot());
        }, 600);
    },

    onDataLoaded(devices, geofenceConfig = { geofences: [], geofenceRadiiMeters: [100, 200] }) {
        Simulation.configureGeofences(geofenceConfig);
        Simulation.loadDevices(devices);
        MapRenderer.renderGeofences(geofenceConfig);
        document.getElementById('simulationCard').classList.remove('hidden');
        document.getElementById('visualCard').classList.remove('hidden');
        document.getElementById('manualCard').classList.remove('hidden');
        document.getElementById('geofenceCard').classList.remove('hidden');
        document.getElementById('progressCard').classList.remove('hidden');
        document.getElementById('exportCard').classList.remove('hidden');
        this.renderVisualDeviceList(devices);
        this.renderManualDeviceList(devices);
        this.populateReportDeviceSelector(devices);
        this.updateGeofencePanel(geofenceConfig);
        this._setSimulationButtons('stopped');
        this.updateSimulationSnapshot(Simulation.getSnapshot());
    },

    renderVisualDeviceList(devices) {
        const container = document.getElementById('visualDeviceList');
        container.innerHTML = '';
        devices.forEach((device, index) => {
            const wrapper = document.createElement('label');
            wrapper.className = 'device-check-item';
            wrapper.innerHTML = `
                <input type="checkbox" class="visual-device-checkbox" value="${Utils.escapeHtml(device.deviceId)}" ${index < 2 ? 'checked' : ''}>
                <span>${Utils.escapeHtml(device.deviceId)}</span>
            `;
            container.appendChild(wrapper);
        });
        this.applyVisualizationSelection();
    },

    renderManualDeviceList(devices) {
        const container = document.getElementById('manualDeviceList');
        container.innerHTML = '';
        devices.forEach((device) => {
            const wrapper = document.createElement('label');
            wrapper.className = 'device-check-item';
            wrapper.innerHTML = `
                <input type="checkbox" class="manual-device-checkbox" value="${Utils.escapeHtml(device.deviceId)}">
                <span>${Utils.escapeHtml(device.deviceId)}</span>
            `;
            container.appendChild(wrapper);
        });
    },

    getSelectedVisualDeviceIds() {
        return [...document.querySelectorAll('.visual-device-checkbox:checked')].map((checkbox) => checkbox.value);
    },

    getSelectedManualDeviceIds() {
        return [...document.querySelectorAll('.manual-device-checkbox:checked')].map((checkbox) => checkbox.value);
    },

    getManualPolicy() {
        return document.getElementById('manualPolicySelect').value;
    },

    isLocalOnly() {
        return !!document.getElementById('localOnlyMode')?.checked;
    },

    setManualControlState(active, count) {
        document.getElementById('takeManualBtn').classList.toggle('hidden', active);
        document.getElementById('continueManualBtn').classList.toggle('hidden', !active);
        document.getElementById('cancelManualBtn').classList.toggle('hidden', !active);
        Utils.updateStatus('manual-status', active ? 'warn' : 'good', active ? `Controlling ${count}` : 'Idle');
    },

    updateSimulationSnapshot(snapshot) {
        document.getElementById('activeCount').textContent = String(snapshot.active);
        document.getElementById('completedCount').textContent = String(snapshot.completed);
        document.getElementById('pointsSentCount').textContent = Utils.formatNumber(snapshot.pointsSent);
        this.updateProgressPanel(snapshot);

        if (!snapshot.running && snapshot.completed > 0 && snapshot.completed === snapshot.totalDevices) {
            this._setSimulationButtons('completed');
        }
    },

    updateGeofencePanel(geofenceConfig = Simulation.getGeofenceConfig()) {
        const summaryEl = document.getElementById('geofenceSummary');
        const listEl = document.getElementById('geofenceList');
        if (!summaryEl) return;
        const geofences = Array.isArray(geofenceConfig.geofences) ? geofenceConfig.geofences : [];
        const radii = Array.isArray(geofenceConfig.geofenceRadiiMeters) && geofenceConfig.geofenceRadiiMeters.length > 0
            ? geofenceConfig.geofenceRadiiMeters
            : [100, 200];
        if (geofences.length === 0) {
            summaryEl.textContent = 'No geofences loaded. Add geofences[] in JSON, or use Add Geofence below.';
        } else {
            const preview = geofences.slice(0, 5).map((geofence) => `${Utils.escapeHtml(geofence.name)} (${Number(geofence.lat).toFixed(5)}, ${Number(geofence.lng).toFixed(5)})`).join('<br>');
            summaryEl.innerHTML = `Radii: ${radii.join('m, ')}m<br>${preview}${geofences.length > 5 ? `<br>...+${geofences.length - 5} more` : ''}`;
        }

        if (listEl) {
            listEl.innerHTML = geofences.map((geofence) => `
                <div class="geofence-list-item">
                    <span class="geofence-list-name">${Utils.escapeHtml(geofence.name)}</span>
                    <span class="geofence-list-coords">(${Number(geofence.lat).toFixed(5)}, ${Number(geofence.lng).toFixed(5)})</span>
                    <button class="btn-icon" data-action="remove-geofence" data-geofence-id="${Utils.escapeHtml(geofence.id)}" title="Remove">🗑️</button>
                </div>
            `).join('');
        }
    },

    _updateAddGeofenceButton() {
        const btn = document.getElementById('addGeofenceBtn');
        if (!btn) return;
        btn.textContent = this._addGeofenceMode ? '🎯 Click map to place — click here to stop' : '🎯 Add Geofence';
        btn.classList.toggle('btn-warning', this._addGeofenceMode);
        MapRenderer.map.getContainer().style.cursor = this._addGeofenceMode ? 'crosshair' : '';
    },

    populateReportDeviceSelector(devices) {
        const select = document.getElementById('reportVehicleSelect');
        if (!select) return;
        const previous = select.value;
        while (select.children.length > 1) {
            select.removeChild(select.lastChild);
        }
        devices.forEach((device) => {
            select.add(new Option(device.deviceId, device.deviceId));
        });
        if ([...devices.map((device) => device.deviceId)].includes(previous)) {
            select.value = previous;
        }
    },

    downloadVehicleGeofenceReport() {
        const deviceId = document.getElementById('reportVehicleSelect').value;
        if (!deviceId) {
            Utils.log('❌ Select a vehicle first');
            return;
        }
        const events = Simulation.getGeofenceEventsForDevice(deviceId);
        if (!events.length) {
            Utils.log(`⚠️ No geofence events for ${deviceId}`);
            return;
        }
        const csv = Simulation.buildGeofenceCsv(events);
        const fileName = `geofence-${deviceId}-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.csv`;
        Utils.downloadBlob(fileName, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        Utils.log(`💾 Vehicle geofence CSV downloaded: ${fileName}`);
    },

    downloadCombinedGeofenceReport() {
        const events = Simulation.getCombinedGeofenceEvents();
        if (!events.length) {
            Utils.log('⚠️ No geofence events to export');
            return;
        }
        const csv = Simulation.buildGeofenceCsv(events);
        const fileName = `geofence-all-devices-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.csv`;
        Utils.downloadBlob(fileName, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        Utils.log(`💾 Combined geofence CSV downloaded: ${fileName}`);
    },

    updateProgressPanel(snapshot) {
        const summary = document.getElementById('progressSummary');
        const bar = document.getElementById('overallProgressBar');
        const text = document.getElementById('overallProgressText');
        const eta = document.getElementById('etaInfo');
        const list = document.getElementById('deviceProgressList');
        if (!summary || !bar || !text || !eta || !list) return;

        summary.innerHTML = `
            Completed Devices: <strong>${snapshot.completed}/${snapshot.totalDevices}</strong><br>
            Remaining Devices: <strong>${Math.max(0, snapshot.totalDevices - snapshot.completed)}</strong><br>
            Completed Points: <strong>${Utils.formatNumber(snapshot.completedCoordinates || 0)}/${Utils.formatNumber(snapshot.totalCoordinates || 0)}</strong><br>
            Mode: <strong>${this.isLocalOnly() ? 'Local only' : 'API + geofence'}</strong>
        `;
        bar.style.width = `${Math.max(0, Math.min(100, snapshot.percent || 0)).toFixed(1)}%`;
        text.textContent = `${(snapshot.percent || 0).toFixed(1)}%`;
        eta.textContent = snapshot.etaMs !== null && snapshot.etaMs !== undefined
            ? `Estimated remaining time: ${Utils.formatDuration(snapshot.etaMs)}`
            : 'Estimated remaining time: --';

        list.innerHTML = (snapshot.devices || []).slice().sort((a, b) => a.deviceId.localeCompare(b.deviceId)).map((device) => `
            <div class="device-progress-card">
                <div class="device-progress-header">
                    <span>${Utils.escapeHtml(device.deviceId)}</span>
                    <span class="device-status-badge">${device.status}</span>
                    <span>${(device.percent || 0).toFixed(1)}%</span>
                </div>
                <div class="device-position-line">📍 Point ${Math.min(device.currentIndex + 1, device.plannedCount)}/${device.plannedCount}${device.currentPointName ? ` — ${Utils.escapeHtml(device.currentPointName)}` : ''}</div>
                <div class="device-progress-track">
                    <div class="device-progress-fill ${this.getProgressBarClass(device.status)}" style="width:${Math.max(0, Math.min(100, device.percent || 0)).toFixed(1)}%"></div>
                </div>
                <div class="device-geofence">${this.formatGeofenceMetricsForRow(device.geofence)}${this.formatNextGeofenceChip(device.nextGeofence)}</div>
                ${this.buildDeviceSpeedControl(device)}
                ${this.buildDeviceControls(device)}
                ${this.buildDeviceLog(device.deviceId)}
            </div>
        `).join('');

        list.querySelectorAll('.device-log-toggle').forEach((details) => {
            details.addEventListener('toggle', () => {
                if (details.open) this._expandedLogDeviceIds.add(details.dataset.deviceId);
                else this._expandedLogDeviceIds.delete(details.dataset.deviceId);
            });
        });
    },

    formatNextGeofenceChip(nextGeofence) {
        if (!nextGeofence) return '';
        return `<span class="geofence-chip is-next" title="Nearest geofence not yet entered">➡ Next: ${Utils.escapeHtml(nextGeofence.name)} (~${Utils.formatNumber(nextGeofence.distanceMeters)}m)</span>`;
    },

    // Step buttons (not a free-typed number input) because deviceProgressList is fully rebuilt via
    // innerHTML every 600ms - a text input would lose the user's cursor/focus mid-keystroke.
    buildDeviceSpeedControl(device) {
        const multiplier = device.speedMultiplier ?? 1;
        return `
            <div class="device-speed-control">
                <span>Speed: ${multiplier.toFixed(1)}x</span>
                <button class="btn btn-small" data-action="speed-down" data-device-id="${Utils.escapeHtml(device.deviceId)}" title="Slow this vehicle down">🐢</button>
                <button class="btn btn-small" data-action="speed-up" data-device-id="${Utils.escapeHtml(device.deviceId)}" title="Speed this vehicle up">🐇</button>
            </div>
        `;
    },

    buildDeviceControls(device) {
        if (device.status === 'active') {
            return `
                <div class="device-controls">
                    <button class="btn btn-small device-hold-btn" data-action="hold" data-device-id="${Utils.escapeHtml(device.deviceId)}">⏸️ Hold</button>
                    <button class="btn btn-small btn-danger" data-action="stop" data-device-id="${Utils.escapeHtml(device.deviceId)}">⏹️ Stop</button>
                </div>
            `;
        }
        if (device.status === 'paused') {
            return `
                <div class="device-controls">
                    <button class="btn btn-small btn-success" data-action="resume" data-device-id="${Utils.escapeHtml(device.deviceId)}">▶️ Resume</button>
                    <button class="btn btn-small btn-danger" data-action="stop" data-device-id="${Utils.escapeHtml(device.deviceId)}">⏹️ Stop</button>
                </div>
            `;
        }
        if (device.status === 'manual') {
            return `<div class="device-controls device-controls-note">🖐️ Under manual drag control — use the Manual Control panel</div>`;
        }
        return '';
    },

    buildDeviceLog(deviceId) {
        const events = Simulation.getGeofenceEventsForDevice(deviceId);
        const isOpen = this._expandedLogDeviceIds.has(deviceId);
        const rows = events.slice().reverse().map((event) => {
            const time = event.timestamp ? new Date(event.timestamp).toLocaleTimeString() : '--';
            const icon = event.eventType === 'entry' ? '🟢' : '🔴';
            const dwell = event.eventType === 'exit' ? ` · dwell ${Utils.formatDuration(event.dwellMs)}` : '';
            return `<div class="log-entry">${icon} <strong>${Utils.escapeHtml(event.geofenceName)}</strong> (${event.radiusMeters}m) ${event.eventType} @ ${time}${dwell}</div>`;
        }).join('') || '<div class="log-entry log-entry-empty">No crossings yet.</div>';

        return `
            <details class="device-log-toggle" data-device-id="${Utils.escapeHtml(deviceId)}" ${isOpen ? 'open' : ''}>
                <summary>🕒 Crossing Log (${events.length})</summary>
                <div class="device-log-list">${rows}</div>
            </details>
        `;
    },

    getProgressBarClass(status) {
        if (status === 'completed') return 'is-completed';
        if (status === 'active') return 'is-active';
        if (status === 'paused') return 'is-paused';
        if (status === 'manual') return 'is-manual';
        return 'is-stopped';
    },

    formatGeofenceMetricsForRow(metrics = {}) {
        const radii = Simulation.geofenceRadiiMeters || [];
        if (!radii.length) return '<span class="geofence-chip">No geofence</span>';
        return radii.map((radius) => {
            const entry = metrics[radius] || { insideCount: 0, entries: 0, exits: 0, activeGeofences: [] };
            const activeName = entry.activeGeofences?.[0]?.name;
            const className = activeName ? 'geofence-chip is-active' : 'geofence-chip';
            const label = activeName ? `${radius}m ${Utils.escapeHtml(activeName)}` : `${radius}m in-transit`;
            return `<span class="${className}">${label} • e:${entry.entries} x:${entry.exits}</span>`;
        }).join('');
    },

    _setSimulationButtons(mode) {
        const startBtn = document.getElementById('startBtn');
        const pauseBtn = document.getElementById('pauseBtn');
        const resumeBtn = document.getElementById('resumeBtn');
        const stopBtn = document.getElementById('stopBtn');

        if (mode === 'running') {
            startBtn.classList.add('hidden');
            pauseBtn.classList.remove('hidden');
            resumeBtn.classList.add('hidden');
            stopBtn.disabled = false;
            return;
        }

        if (mode === 'paused') {
            startBtn.classList.add('hidden');
            pauseBtn.classList.add('hidden');
            resumeBtn.classList.remove('hidden');
            stopBtn.disabled = false;
            return;
        }

        startBtn.classList.remove('hidden');
        pauseBtn.classList.add('hidden');
        resumeBtn.classList.add('hidden');
        stopBtn.disabled = true;
    },

    _setAllManualSelections(value) {
        document.querySelectorAll('.manual-device-checkbox').forEach((checkbox) => {
            checkbox.checked = value;
        });
    },

    _setManualSelections(deviceIds) {
        const selectedSet = new Set(deviceIds || []);
        document.querySelectorAll('.manual-device-checkbox').forEach((checkbox) => {
            checkbox.checked = selectedSet.has(checkbox.value);
        });
    },

    _setAllVisualSelections(value) {
        document.querySelectorAll('.visual-device-checkbox').forEach((checkbox) => {
            checkbox.checked = value;
        });
        this.applyVisualizationSelection();
    },

    applyVisualizationSelection() {
        const selectedIds = this.getSelectedVisualDeviceIds();
        MapRenderer.setVisualizedDevices(selectedIds);
        if (selectedIds.length === 0) {
            Utils.log('👁️ No devices selected for visualization');
            return;
        }
        Utils.log(`👁️ Visualizing: ${selectedIds.join(', ')}`);
    },

    syncVisualSelectionFromMap(selectedIds) {
        const selectedSet = new Set(selectedIds || []);
        document.querySelectorAll('.visual-device-checkbox').forEach((checkbox) => {
            checkbox.checked = selectedSet.has(checkbox.value);
        });
        if (selectedSet.size > 0) {
            Utils.log(`👁️ Visualization auto-updated for manual drag: ${[...selectedSet].join(', ')}`);
        }
    }
};

window.App = App;

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});
