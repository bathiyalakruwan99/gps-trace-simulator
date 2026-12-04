const ExportManager = {
    exportActualPathJson() {
        const includeGeofences = document.getElementById('includeGeofencesInExport')?.checked ?? true;
        const payload = Simulation.getExportPayload({ includeGeofences });
        const fileName = `actual-path-live-manual-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
        const content = JSON.stringify(payload, null, 2);
        Utils.downloadBlob(fileName, new Blob([content], { type: 'application/json;charset=utf-8' }));
        Utils.log(`💾 Exported actual path JSON${includeGeofences ? ' (with geofences)' : ''}: ${fileName}`);
    },

    async exportMapPng() {
        const fileName = `live-manual-map-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`;
        try {
            await MapRenderer.exportMapAsPng(fileName);
            Utils.log(`🖼️ Exported map PNG: ${fileName}`);
            document.getElementById('exportHint').textContent = 'Map PNG exported successfully.';
        } catch (error) {
            Utils.log(`⚠️ PNG export unavailable: ${error.message}`);
            document.getElementById('exportHint').textContent = 'Could not export PNG: ' + error.message;
        }
    }
};

window.ExportManager = ExportManager;
