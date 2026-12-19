export const FRONTEND_INVOKE_PAYLOAD_LIMIT = 500 * 1000;
export const OBJECT_STORE_LIMIT = 1000 ** 3;

export function utf8ByteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).length;
}

export function jsonByteLength(value) {
  return utf8ByteLength(JSON.stringify(value ?? null));
}

export function invokePayloadFits(payload) {
  return jsonByteLength(payload) <= FRONTEND_INVOKE_PAYLOAD_LIMIT;
}
