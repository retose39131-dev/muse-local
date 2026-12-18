import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

function b64url(value: Uint8Array | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function sha256(value: Uint8Array | Buffer): Buffer {
  return createHash("sha256").update(value).digest();
}

function cborHead(major: number, length: number): Buffer {
  if (length < 24) {
    return Buffer.from([(major << 5) | length]);
  }
  if (length < 0x100) {
    return Buffer.from([(major << 5) | 24, length]);
  }
  if (length < 0x10000) {
    const buffer = Buffer.alloc(3);
    buffer[0] = (major << 5) | 25;
    buffer.writeUInt16BE(length, 1);
    return buffer;
  }
  if (length < 0x100000000) {
    const buffer = Buffer.alloc(5);
    buffer[0] = (major << 5) | 26;
    buffer.writeUInt32BE(length, 1);
    return buffer;
  }
  throw new Error("CBOR length is too large");
}

function cborEncode(value: unknown): Buffer {
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new Error("Only integer CBOR numbers are supported in tests");
    }
    if (value >= 0) return cborHead(0, value);
    return cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) {
    const bytes = Buffer.from(value);
    return Buffer.concat([cborHead(2, bytes.length), bytes]);
  }
  if (Array.isArray(value)) {
    return Buffer.concat([
      cborHead(4, value.length),
      ...value.map((item) => cborEncode(item)),
    ]);
  }
  if (value instanceof Map) {
    const parts: Buffer[] = [cborHead(5, value.size)];
    for (const [key, entry] of value.entries()) {
      parts.push(cborEncode(key), cborEncode(entry));
    }
    return Buffer.concat(parts);
  }
  if (value === null || value === undefined) {
    return Buffer.from([0xf6]);
  }
  if (typeof value === "boolean") {
    return Buffer.from([value ? 0xf5 : 0xf4]);
  }
  throw new Error(`Unsupported CBOR value: ${String(value)}`);
}

/**
 * A deterministic software WebAuthn authenticator that produces real
 * "none" attestations and ES256 assertions using Node's P-256 implementation.
 * It mirrors what a platform authenticator returns to the browser and lets the
 * Control Plane tests exercise the full WebAuthn verification path.
 */
export class SoftwareAuthenticator {
  readonly rpID: string;
  readonly credentialId = randomBytes(32);
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  private counter = 0;

  constructor(rpID: string) {
    this.rpID = rpID;
    const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = pair.privateKey;
    this.publicKey = pair.publicKey;
  }

  private rpIdHash(): Buffer {
    return sha256(Buffer.from(this.rpID, "utf8"));
  }

  private cosePublicKey(): Buffer {
    const jwk = this.publicKey.export({ format: "jwk" });
    if (!jwk.x || !jwk.y) {
      throw new Error("P-256 public key is missing coordinates");
    }
    return cborEncode(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x, "base64url")],
        [-3, Buffer.from(jwk.y, "base64url")],
      ]),
    );
  }

  registrationResponse(input: {
    challenge: string;
    origin: string;
    id?: string;
    transports?: string[];
  }) {
    const clientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge: input.challenge,
        origin: input.origin,
        crossOrigin: false,
      }),
      "utf8",
    );
    const credId = input.id
      ? Buffer.from(input.id, "base64url")
      : this.credentialId;
    const flags = Buffer.from([0x45]); // UP | UV | AT
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(0, 0);
    const aaguid = Buffer.alloc(16);
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(credId.length, 0);
    const authData = Buffer.concat([
      this.rpIdHash(),
      flags,
      counter,
      aaguid,
      idLength,
      credId,
      this.cosePublicKey(),
    ]);
    const attestationObject = cborEncode(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map<string, unknown>()],
        ["authData", authData],
      ]),
    );
    return {
      id: b64url(credId),
      rawId: b64url(credId),
      type: "public-key" as const,
      response: {
        clientDataJSON: b64url(clientData),
        attestationObject: b64url(attestationObject),
        transports: input.transports ?? ["internal"],
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform" as const,
    };
  }

  authenticationResponse(input: {
    challenge: string;
    origin: string;
    signatureOverride?: Buffer;
    counterOverride?: number;
  }) {
    this.counter += 1;
    const counterValue = input.counterOverride ?? this.counter;
    const clientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: input.challenge,
        origin: input.origin,
        crossOrigin: false,
      }),
      "utf8",
    );
    const flags = Buffer.from([0x05]); // UP | UV
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(counterValue, 0);
    const authData = Buffer.concat([
      this.rpIdHash(),
      flags,
      counter,
    ]);
    const signature =
      input.signatureOverride ??
      sign("sha256", Buffer.concat([authData, sha256(clientData)]), {
        key: this.privateKey,
        dsaEncoding: "der",
      });
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key" as const,
      response: {
        clientDataJSON: b64url(clientData),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
        userHandle: b64url(Buffer.from("muse-local-owner-1", "utf8")),
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform" as const,
    };
  }
}
