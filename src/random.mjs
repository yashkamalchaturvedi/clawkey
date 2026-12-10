// Browser-safe: uses the Web Crypto API, which Node 18+ exposes globally too.

import { ClawkeyError } from "./errors.mjs";

export const CHARSETS = {
  hex: "0123456789abcdef",
  base64: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  alphanumeric: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
  ascii: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&*+-_=?@^~",
};

const bytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** Rejection sampling, so every character of the alphabet is equally likely. */
export function generateValue(length, charsetName = "alphanumeric") {
  const alphabet = CHARSETS[charsetName];
  if (!alphabet) throw new ClawkeyError(`unknown charset "${charsetName}" (hex, base64, alphanumeric, ascii)`);
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length) {
    for (const byte of bytes(length * 2)) {
      if (byte >= limit) continue;
      out += alphabet[byte % alphabet.length];
      if (out.length === length) break;
    }
  }
  return out;
}
