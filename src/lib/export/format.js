export function dateDisplay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "")
    ? value.split("-").reverse().join(".")
    : value || "";
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}
