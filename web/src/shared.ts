import type { PositionFix } from '../../shared/client';

export function money(paise: number) {
  return (
    '₹' +
    (paise / 100).toLocaleString('en-IN', {
      minimumFractionDigits: paise % 100 ? 2 : 0,
      maximumFractionDigits: 2,
    })
  );
}

export async function position(requireLocation: boolean, maximumAge = 0) {
  if (!requireLocation) return;
  if (!navigator.geolocation) throw Error('Location requires HTTPS and a compatible browser.');
  return new Promise<PositionFix>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => resolve({ latitude, longitude, accuracy }),
      () =>
        reject(
          Error(
            'Could not verify your location. Enable precise location and try again inside the store.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 12000, maximumAge },
    ),
  );
}
