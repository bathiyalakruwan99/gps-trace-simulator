const API = {
    _token: '',
    _apiCalls: 0,
    _errors: 0,

    init() {
        document.getElementById('tokenInput').value = '';
        this._notifyStats();
    },

    setTokenFromInput() {
        const input = document.getElementById('tokenInput');
        this._token = input.value.trim().replace(/^Bearer\s+/i, '');
        input.value = '';
        Utils.updateStatus('token-status', 'good', this._token ? 'Ready' : 'Optional');
    },

    inspectToken() {
        const token = document.getElementById('tokenInput').value.trim().replace(/^Bearer\s+/i, '') || this._token;
        if (!token) {
            Utils.log('No bearer token entered');
            return;
        }
        const parts = token.split('.');
        Utils.log(`Bearer token length: ${token.length}; segments: ${parts.length}`);
        if (parts.length !== 3) return;
        try {
            const part = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            const payload = JSON.parse(atob(part));
            if (typeof payload.exp === 'number') {
                const expiry = new Date(payload.exp * 1000);
                Utils.log(`Token expires at ${expiry.toLocaleString()}`);
            }
        } catch {
            Utils.log('Token has no readable JWT payload');
        }
    },

    resetStats() {
        this._apiCalls = 0;
        this._errors = 0;
        this._notifyStats();
    },

    async sendGPS(deviceId, point) {
        if (App.isLocalOnly()) return { success: true, localOnly: true };
        try {
            const endpoint = new URL(document.getElementById('endpointUrl').value.trim());
            if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
                throw new Error('Enter an HTTP or HTTPS Endpoint URL without credentials');
            }

            const headers = { 'Content-Type': 'application/json' };
            if (this._token) headers.Authorization = `Bearer ${this._token}`;
            const payload = {
                deviceId,
                lat: Number(point.lat),
                lon: Number(point.lng),
                timestamp: point.timestamp || new Date().toISOString(),
                speed: Number(point.speed ?? 35)
            };

            this._apiCalls += 1;
            this._notifyStats();
            const response = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                redirect: 'error',
                signal: AbortSignal.timeout(10000)
            });
            if (response.ok) return { success: true, status: response.status };
            if (response.status === 401) Utils.updateStatus('token-status', 'bad', 'Unauthorized');
            throw new Error(`HTTP ${response.status}`);
        } catch (error) {
            this._errors += 1;
            this._notifyStats();
            return { success: false, error: error.message };
        }
    },

    _notifyStats() {
        Utils.updateStatus('api-status', this._errors > 0 ? 'warn' : 'good',
            `${this._apiCalls} calls / ${this._errors} errors`);
    }
};

window.API = API;
