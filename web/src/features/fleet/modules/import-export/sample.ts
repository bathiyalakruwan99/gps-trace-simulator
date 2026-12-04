export const SAMPLE_JSON = {
  geofenceRadiiMeters: [150],
  geofences: [
    { id: 'GF-1', name: 'Colombo Fort Hub', lat: 6.9271, lng: 79.8612 },
    { id: 'GF-2', name: 'Pettah Hub', lat: 6.9308, lng: 79.8549 },
    { id: 'GF-3', name: 'Bambalapitiya Zone', lat: 6.9147, lng: 79.8736 },
  ],
  devices: [
    {
      deviceId: 'VAN-1',
      coordinates: [
        { lat: 6.9271, lng: 79.8612, duration: 3000, speed: 0, name: 'Colombo Fort' },
        { lat: 6.9308, lng: 79.8549, duration: 3000, speed: 42, name: 'Pettah' },
        { lat: 6.9219, lng: 79.8527, duration: 2500, speed: 30, name: 'Maligawatta' },
        { lat: 6.9147, lng: 79.8736, duration: 3000, speed: 38, name: 'Bambalapitiya' },
        { lat: 6.8989, lng: 79.8542, duration: 3000, speed: 0, name: 'Wellawatte' },
      ],
    },
    {
      deviceId: 'VAN-2',
      coordinates: [
        { lat: 6.928, lng: 79.86, duration: 3000, speed: 0, name: 'Start B' },
        { lat: 6.9308, lng: 79.8549, duration: 3000, speed: 30, name: 'Pettah B' },
        { lat: 6.9219, lng: 79.8527, duration: 2500, speed: 36, name: 'Maligawatta B' },
        { lat: 6.9147, lng: 79.8736, duration: 3000, speed: 34, name: 'Bambalapitiya B' },
        { lat: 6.8989, lng: 79.8542, duration: 3000, speed: 0, name: 'Wellawatte B' },
      ],
    },
  ],
}
