/**
 * The entire uncertainty circle must fit inside the store.
 * @param {{latitude:number,longitude:number,radius:number}} store
 * @param {{latitude:number,longitude:number,accuracy:number}} position
 */
export function boundaryResult(store, { latitude, longitude, accuracy }) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((latitude - store.latitude) * rad) / 2) ** 2 +
    Math.cos(latitude * rad) *
      Math.cos(store.latitude * rad) *
      Math.sin(((longitude - store.longitude) * rad) / 2) ** 2;
  const metres = 2 * 6371000 * Math.asin(Math.sqrt(Math.min(a, 1)));
  if (metres + accuracy <= store.radius) return 'inside';
  if (metres - accuracy > store.radius) return 'outside';
  return 'uncertain';
}

export function inside(store, position) {
  return boundaryResult(store, position) === 'inside';
}
