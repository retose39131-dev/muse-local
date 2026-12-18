import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_N = 32_768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAX_MEMORY = 128 * 1024 * 1024;
const SALT_LENGTH = 16;
const HASH_PREFIX = "scrypt";
const HASH_VERSION = "1";

function derive(
  password: string,
  salt: Buffer,
  cost: { N: number; r: number; p: number },
): Buffer {
  return scryptSync(password, salt, SCRYPT_KEY_LENGTH, {
    N: cost.N,
    r: cost.r,
    p: cost.p,
    maxmem: SCRYPT_MAX_MEMORY,
  });
}

export function hashPassword(password: string): string {
  if (password.length === 0) {
    throw new Error("Cannot hash an empty password");
  }
  const salt = randomBytes(SALT_LENGTH);
  const hash = derive(password, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return [
    HASH_PREFIX,
    HASH_VERSION,
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("base64url"),
    hash.toString("base64url"),
  ].join("$");
}

export function verifyPassword(password: string, encoded: string): boolean {
  if (!password || !encoded) return false;
  const parts = encoded.split("$");
  if (parts.length !== 7 || parts[0] !== HASH_PREFIX || parts[1] !== HASH_VERSION) {
    return false;
  }
  const N = Number(parts[2]);
  const r = Number(parts[3]);
  const p = Number(parts[4]);
  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < 1024 ||
    N > 1_048_576 ||
    r < 1 ||
    r > 32 ||
    p < 1 ||
    p > 16
  ) {
    return false;
  }

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[5] ?? "", "base64url");
    expected = Buffer.from(parts[6] ?? "", "base64url");
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length !== SCRYPT_KEY_LENGTH) {
    return false;
  }

  let actual: Buffer;
  try {
    actual = derive(password, salt, { N, r, p });
  } catch {
    return false;
  }
  return timingSafeEqual(actual, expected);
}
