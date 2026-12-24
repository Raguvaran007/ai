import { isNativePlatform } from './api.ts';

export interface DeviceCoords {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

/**
 * One-shot device geolocation request with explicit permission prompt.
 * Works on Android Capacitor APK (via @capacitor/geolocation), mobile/desktop browsers, and installed PWAs.
 * Never tracks location continuously in the background.
 */
export async function requestCurrentDevicePosition(): Promise<DeviceCoords> {
  if (isNativePlatform()) {
    const { Geolocation } = await import('@capacitor/geolocation');
    const perms = await Geolocation.checkPermissions();
    if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
      const requested = await Geolocation.requestPermissions();
      if (requested.location !== 'granted' && requested.coarseLocation !== 'granted') {
        throw new Error('Location permission denied. You can search and select a city manually.');
      }
    }
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: false,
      timeout: 12_000,
      maximumAge: 60_000,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation is not supported on this device/browser. Please select a city manually.');
  }

  return new Promise<DeviceCoords>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission denied. You can search and select a city manually.'));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          reject(new Error('Could not determine your position. Please select a city manually.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Location request timed out. Please try again or search manually.'));
        } else {
          reject(new Error('Could not access device location. Please select a city manually.'));
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 12_000,
        maximumAge: 60_000,
      }
    );
  });
}
