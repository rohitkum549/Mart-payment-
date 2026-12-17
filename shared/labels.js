// Shelf QR values identify a pack and an optional public promotion. No price or payee.
export function itemLabel(branch, barcode) {
  return 'SC1:ITEM:' + branch + ':' + barcode;
}
export function offerLabel(branch, barcode, code) {
  return 'SC1:OFFER:' + branch + ':' + barcode + ':' + code;
}
