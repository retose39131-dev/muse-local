import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushSubscriptionMaterial {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface SendWebPushInput {
  subscription: PushSubscriptionMaterial;
  payload: string;
  vapid: VapidKeyPair;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  ttlSeconds?: number;
  now?: Date;
}

const DEFAULT_PUSH_TTL_SECONDS = 300;
const DEFAULT_PUSH_TIMEOUT_MS = 5_000;
const RECORD_SIZE = 4096;

function base64UrlEncode(value: Buffer | string): string {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function hmacSha256(key: Buffer, data: Buffer): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function hkdfExpand(prk: Buffer, info: Buffer, length: number): Buffer {
  const chunks: Buffer[] = [];
  let previous: Buffer = Buffer.alloc(0);
  let counter = 1;
  let total = 0;
  while (total < length) {
    const block = hmacSha256(
      prk,
      Buffer.concat([previous, info, Buffer.from([counter])]),
    );
    chunks.push(block);
    previous = block;
    total += block.length;
    counter += 1;
  }
  return Buffer.concat(chunks).subarray(0, length);
}

function rawPublicKeyFromKeyObject(publicKey: KeyObject): Buffer {
  const der = publicKey.export({ format: "der", type: "spki" });
  const raw = Buffer.from(der).subarray(-65);
  if (raw.length !== 65 || raw[0] !== 0x04) {
    throw new Error("Unable to derive uncompressed P-256 public key");
  }
  return raw;
}

export function generateVapidKeyPair(subject = "mailto:owner@muse.local"): VapidKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const rawPublic = rawPublicKeyFromKeyObject(publicKey);
  const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" });
  return {
    publicKey: base64UrlEncode(rawPublic),
    privateKey: base64UrlEncode(Buffer.from(pkcs8)),
    subject,
  };
}

export function createVapidJwt(input: {
  audience: string;
  subject: string;
  publicKey: string;
  privateKey: string;
  expiresInSeconds?: number;
  now?: Date;
}): string {
  const header = base64UrlEncode(
    JSON.stringify({ typ: "JWT", alg: "ES256" }),
  );
  const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000);
  const claims = base64UrlEncode(
    JSON.stringify({
      aud: input.audience,
      exp: nowSeconds + (input.expiresInSeconds ?? 12 * 60 * 60),
      sub: input.subject,
    }),
  );
  const signingInput = `${header}.${claims}`;
  const key = createPrivateKey({
    key: Buffer.from(input.privateKey, "base64url"),
    format: "der",
    type: "pkcs8",
  });
  const signature = sign("sha256", Buffer.from(signingInput), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/**
 * Encrypts a Web Push payload using RFC 8291 aes128gcm content encoding.
 * The returned body is ready to POST to the subscription endpoint.
 */
export function encryptWebPushPayload(input: {
  payload: Buffer;
  p256dh: string;
  auth: string;
}): Buffer {
  const userAgentPublic = Buffer.from(input.p256dh, "base64url");
  if (userAgentPublic.length !== 65 || userAgentPublic[0] !== 0x04) {
    throw new Error("Push subscription p256dh key must be an uncompressed P-256 point");
  }
  const authSecret = Buffer.from(input.auth, "base64url");
  if (authSecret.length === 0) {
    throw new Error("Push subscription auth secret is empty");
  }

  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const localPublic = ecdh.getPublicKey();
  const sharedSecret = ecdh.computeSecret(userAgentPublic);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "ascii"),
    userAgentPublic,
    localPublic,
  ]);
  const prk = hmacSha256(authSecret, sharedSecret);
  const ikm = hkdfExpand(prk, keyInfo, 32);
  const salt = randomBytes(16);
  const prk2 = hmacSha256(salt, ikm);
  const contentEncryptionKey = hkdfExpand(
    prk2,
    Buffer.from("Content-Encoding: aes128gcm\0", "ascii"),
    16,
  );
  const nonce = hkdfExpand(
    prk2,
    Buffer.from("Content-Encoding: nonce\0", "ascii"),
    12,
  );

  // A single final record is delimited with 0x02 per RFC 8188.
  const plaintext = Buffer.concat([input.payload, Buffer.from([0x02])]);
  const cipher = createCipheriv("aes-128-gcm", contentEncryptionKey, nonce);
  cipher.setAAD(Buffer.alloc(0));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const ciphertext = Buffer.concat([encrypted, tag]);

  const header = Buffer.alloc(16 + 4 + 1 + localPublic.length);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(localPublic.length, 20);
  localPublic.copy(header, 21);

  return Buffer.concat([header, ciphertext]);
}

export interface WebPushResponse {
  statusCode: number;
}

export async function sendWebPush(
  input: SendWebPushInput,
): Promise<WebPushResponse> {
  const endpointUrl = new URL(input.subscription.endpoint);
  if (endpointUrl.protocol !== "https:" && endpointUrl.protocol !== "http:") {
    throw new Error(`Unsupported push endpoint protocol: ${endpointUrl.protocol}`);
  }
  const payloadBytes = Buffer.from(input.payload, "utf8");
  const body = encryptWebPushPayload({
    payload: payloadBytes,
    p256dh: input.subscription.p256dh,
    auth: input.subscription.auth,
  });
  const jwt = createVapidJwt({
    audience: endpointUrl.origin,
    subject: input.vapid.subject,
    publicKey: input.vapid.publicKey,
    privateKey: input.vapid.privateKey,
    now: input.now,
  });
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;
  const response = await fetchImpl(endpointUrl.toString(), {
    method: "POST",
    headers: {
      Authorization: `vapid t=${jwt}, k=${input.vapid.publicKey}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(input.ttlSeconds ?? DEFAULT_PUSH_TTL_SECONDS),
      Urgency: "normal",
    },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Push endpoint responded with HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`,
    );
  }
  return { statusCode: response.status };
}

export function decodeVapidPublicKey(publicKey: string): Buffer {
  const raw = Buffer.from(publicKey, "base64url");
  if (raw.length !== 65 || raw[0] !== 0x04) {
    throw new Error("VAPID public key is invalid");
  }
  // Validates the point is on the P-256 curve as well.
  createPublicKey({
    key: Buffer.concat([
      // SPKI prefix for an uncompressed P-256 public key.
      Buffer.from(
        "3059301306072a8648ce3d020106082a8648ce3d030107034200",
        "hex",
      ),
      raw,
    ]),
    format: "der",
    type: "spki",
  });
  return raw;
}
