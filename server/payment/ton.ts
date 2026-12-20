const TON_BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{48}$/.test(value)) return null;
  const bits: number[] = [];
  for (const character of value) {
    const index = TON_BASE64URL.indexOf(character);
    if (index < 0) return null;
    for (let bit = 5; bit >= 0; bit -= 1) bits.push((index >> bit) & 1);
  }
  const bytes = new Uint8Array(36);
  for (let i = 0; i < 36; i += 1) {
    let byte = 0;
    for (let bit = 0; bit < 8; bit += 1) byte = (byte << 1) | bits[i * 8 + bit];
    bytes[i] = byte;
  }
  return bytes;
}

function crc16Ccitt(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export type TonAddressCheck = { valid: boolean; network: "mainnet" | "testnet" | "unknown"; bounceable: boolean | null; reason?: string };

export function validateTonAddress(address: string): TonAddressCheck {
  const bytes = decodeBase64Url(address);
  if (!bytes) return { valid: false, network: "unknown", bounceable: null, reason: "Expected a 48-character URL-safe TON address" };
  const flags = bytes[0];
  const testnet = (flags & 0x80) !== 0;
  const baseFlags = flags & 0x7f;
  const bounceable = baseFlags === 0x11 ? true : baseFlags === 0x51 ? false : null;
  if (bounceable === null) return { valid: false, network: "unknown", bounceable: null, reason: "Unsupported TON address flags" };
  const expected = crc16Ccitt(bytes.slice(0, 34));
  const supplied = (bytes[34] << 8) | bytes[35];
  return { valid: expected === supplied, network: testnet ? "testnet" : "mainnet", bounceable, reason: expected === supplied ? undefined : "CRC16 checksum mismatch" };
}
