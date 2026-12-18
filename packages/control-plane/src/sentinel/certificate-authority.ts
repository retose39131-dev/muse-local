import {
  X509Certificate,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";

const CA_COMMON_NAME = "Muse Sentinel Local Root CA";
const CA_ORGANIZATION = "Muse Local";
const ECDSA_WITH_SHA256_OID = "1.2.840.10045.4.3.2";
const CA_CERT_FILE = "ca.crt";
const CA_KEY_FILE = "ca-key.pem";

function encodeLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);
}

function sequence(...items: Buffer[]): Buffer {
  return tlv(0x30, Buffer.concat(items));
}

function set(...items: Buffer[]): Buffer {
  return tlv(0x31, Buffer.concat(items));
}

function boolean(value: boolean): Buffer {
  return tlv(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function integer(value: number): Buffer {
  if (value >= 0 && value < 0x80) {
    return tlv(0x02, Buffer.from([value]));
  }
  const bytes = Buffer.alloc(8);
  bytes.writeBigInt64BE(BigInt(value));
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  return integerFromPositiveBytes(bytes.subarray(start));
}

function integerFromPositiveBytes(raw: Buffer): Buffer {
  let bytes = raw;
  while (bytes.length > 1 && bytes[0] === 0) bytes = bytes.subarray(1);
  if (bytes.length === 0) bytes = Buffer.from([0]);
  if ((bytes[0]! & 0x80) !== 0) {
    bytes = Buffer.concat([Buffer.from([0]), bytes]);
  }
  return tlv(0x02, bytes);
}

function oid(dotted: string): Buffer {
  const parts = dotted.split(".").map((part) => Number(part));
  if (parts.length < 2 || parts.some((part) => !Number.isInteger(part) || part < 0)) {
    throw new Error(`Invalid OID: ${dotted}`);
  }
  const bytes: number[] = [parts[0]! * 40 + parts[1]!];
  for (const part of parts.slice(2)) {
    if (part === 0) {
      bytes.push(0);
      continue;
    }
    const chunks: number[] = [];
    let value = part;
    while (value > 0) {
      chunks.unshift(value & 0x7f);
      value >>= 7;
    }
    for (let i = 0; i < chunks.length; i += 1) {
      bytes.push(i === chunks.length - 1 ? chunks[i]! : chunks[i]! | 0x80);
    }
  }
  return tlv(0x06, Buffer.from(bytes));
}

function utf8String(value: string): Buffer {
  return tlv(0x0c, Buffer.from(value, "utf8"));
}

function ia5String(value: string): Buffer {
  return tlv(0x16, Buffer.from(value, "ascii"));
}

function octetString(value: Buffer): Buffer {
  return tlv(0x04, value);
}

function bitString(value: Buffer, unusedBits = 0): Buffer {
  return tlv(0x03, Buffer.concat([Buffer.from([unusedBits]), value]));
}

function bitStringFromBits(bits: readonly number[]): Buffer {
  if (bits.length === 0) return bitString(Buffer.alloc(0), 0);
  const maxBit = Math.max(...bits);
  const bytes = Buffer.alloc(Math.floor(maxBit / 8) + 1);
  for (const bit of bits) {
    const byteIndex = Math.floor(bit / 8);
    bytes[byteIndex] = (bytes[byteIndex] ?? 0) | (0x80 >> (bit % 8));
  }
  const unusedBits = bytes.length * 8 - (maxBit + 1);
  return bitString(bytes, unusedBits);
}

function utcTime(date: Date): Buffer {
  const year = date.getUTCFullYear();
  if (year < 1950 || year > 2049) {
    throw new Error(`Certificate date out of UTCTime range: ${date.toISOString()}`);
  }
  const pad = (value: number): string => String(value).padStart(2, "0");
  const text =
    pad(year % 100) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z";
  return tlv(0x17, Buffer.from(text, "ascii"));
}

function encodeName(commonName: string, organization: string): Buffer {
  return sequence(
    set(sequence(oid("2.5.4.10"), utf8String(organization))),
    set(sequence(oid("2.5.4.3"), utf8String(commonName))),
  );
}

function extension(extensionOid: string, critical: boolean, value: Buffer): Buffer {
  const parts: Buffer[] = [oid(extensionOid)];
  if (critical) parts.push(boolean(true));
  parts.push(octetString(value));
  return sequence(...parts);
}

function subjectKeyIdentifier(publicKeySpki: Buffer): Buffer {
  const digest = createHash("sha1").update(publicKeySpki).digest();
  return extension("2.5.29.14", false, octetString(digest));
}

function parseIpv6Bytes(address: string): Buffer | null {
  const withoutZone = address.split("%")[0] ?? address;
  if (!withoutZone.includes(":")) return null;
  const halves = withoutZone.split("::");
  if (halves.length > 2) return null;
  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const groups: number[] = [];
    for (const piece of part.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) return null;
      groups.push(Number.parseInt(piece, 16));
    }
    return groups;
  };
  const head = parseGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? "") : [];
  if (!head || !tail) return null;
  const missing = 8 - (head.length + tail.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...head, ...Array.from({ length: missing }, () => 0), ...tail];
  const bytes = Buffer.alloc(16);
  groups.forEach((group, index) => {
    bytes.writeUInt16BE(group, index * 2);
  });
  return bytes;
}

function subjectAltName(host: string): Buffer | null {
  const normalized = host.trim().toLowerCase();
  const ipVersion = net.isIP(normalized);
  if (ipVersion === 4) {
    const octets = normalized.split(".").map((part) => Number(part));
    return sequence(tlv(0x87, Buffer.from(octets)));
  }
  if (ipVersion === 6) {
    const bytes = parseIpv6Bytes(normalized);
    if (bytes) return sequence(tlv(0x87, bytes));
  }
  return sequence(tlv(0x82, Buffer.from(normalized, "ascii")));
}

function algorithmIdentifier(): Buffer {
  return sequence(oid(ECDSA_WITH_SHA256_OID));
}

function toPemBlock(label: string, der: Buffer): string {
  const base64 = der.toString("base64");
  const lines = base64.match(/.{1,64}/g) ?? [base64];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

function generateEcKeyPair(): { privateKey: KeyObject; publicKey: KeyObject } {
  return generateKeyPairSync("ec", { namedCurve: "prime256v1" });
}

function randomSerial(): Buffer {
  const serial = randomBytes(16);
  serial[0] = (serial[0] ?? 0) & 0x7f;
  if ((serial[0] ?? 0) === 0) serial[0] = 1;
  return integerFromPositiveBytes(serial);
}

function signCertificate(input: {
  issuerName: Buffer;
  subjectName: Buffer;
  subjectPublicKeySpki: Buffer;
  issuerPrivateKey: KeyObject;
  serial: Buffer;
  notBefore: Date;
  notAfter: Date;
  isCa: boolean;
  subjectAltName?: Buffer | null;
}): Buffer {
  const algorithm = algorithmIdentifier();
  const extensions: Buffer[] = [
    extension(
      "2.5.29.19",
      true,
      input.isCa ? sequence(boolean(true)) : sequence(),
    ),
    extension(
      "2.5.29.15",
      true,
      input.isCa ? bitStringFromBits([0, 5, 6]) : bitStringFromBits([0]),
    ),
    subjectKeyIdentifier(input.subjectPublicKeySpki),
  ];
  if (!input.isCa) {
    extensions.push(
      extension(
        "2.5.29.37",
        false,
        sequence(oid("1.3.6.1.5.5.7.3.1")),
      ),
    );
    if (input.subjectAltName) {
      extensions.push(extension("2.5.29.17", false, input.subjectAltName));
    }
  }

  const tbsCertificate = sequence(
    tlv(0xa0, integer(2)),
    input.serial,
    algorithm,
    input.issuerName,
    sequence(utcTime(input.notBefore), utcTime(input.notAfter)),
    input.subjectName,
    input.subjectPublicKeySpki,
    tlv(0xa3, sequence(...extensions)),
  );
  const signatureValue = sign("sha256", tbsCertificate, input.issuerPrivateKey);
  return sequence(tbsCertificate, algorithm, bitString(signatureValue, 0));
}

function writeFileAtomic(targetPath: string, content: string, mode: number): void {
  const tempPath = `${targetPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tempPath, content, { encoding: "utf8", mode });
  try {
    chmodSync(tempPath, mode);
    renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Ignore cleanup failures; the original file remains untouched.
    }
    throw error;
  }
}

export interface HostCertificate {
  certPem: string;
  keyPem: string;
}

/**
 * Internal Sentinel root CA. The private key is persisted only inside the
 * Control Plane data directory and never leaves this object for the Sandbox.
 */
export class InternalCertificateAuthority {
  private readonly certPemValue: string;
  private readonly privateKey: KeyObject;
  private readonly caSubjectDer: Buffer;
  private readonly leafCache = new Map<
    string,
    HostCertificate & { secureContext: tls.SecureContext }
  >();
  private readonly caDir: string | null;

  private constructor(
    certPem: string,
    privateKey: KeyObject,
    options: { caDir: string | null },
  ) {
    this.certPemValue = certPem;
    this.privateKey = privateKey;
    this.caSubjectDer = encodeName(CA_COMMON_NAME, CA_ORGANIZATION);
    this.caDir = options.caDir;
  }

  get certPem(): string {
    return this.certPemValue;
  }

  get certPath(): string | null {
    return this.caDir ? path.join(this.caDir, CA_CERT_FILE) : null;
  }

  get keyPath(): string | null {
    return this.caDir ? path.join(this.caDir, CA_KEY_FILE) : null;
  }

  get certificate(): X509Certificate {
    return new X509Certificate(this.certPemValue);
  }

  static loadOrCreate(caDir: string): InternalCertificateAuthority {
    mkdirSync(caDir, { recursive: true, mode: 0o700 });
    const certPath = path.join(caDir, CA_CERT_FILE);
    const keyPath = path.join(caDir, CA_KEY_FILE);
    if (existsSync(certPath) && existsSync(keyPath)) {
      const certPem = readFileSync(certPath, "utf8");
      const keyPem = readFileSync(keyPath, "utf8");
      try {
        chmodSync(keyPath, 0o600);
      } catch {
        // Permissions may be read-only on some mounts; access control is still enforced by the volume.
      }
      const privateKey = createPrivateKey(keyPem);
      const certificate = new X509Certificate(certPem);
      const certPublic = certificate.publicKey.export({ type: "spki", format: "der" });
      const keyPublic = createPublicKey(privateKey).export({
        type: "spki",
        format: "der",
      });
      if (!Buffer.from(certPublic).equals(Buffer.from(keyPublic))) {
        throw new Error(
          `Sentinel CA certificate and private key do not match in ${caDir}`,
        );
      }
      return new InternalCertificateAuthority(certPem, privateKey, {
        caDir,
      });
    }
    if (existsSync(certPath) !== existsSync(keyPath)) {
      throw new Error(
        `Incomplete Sentinel CA material in ${caDir}: both ${CA_CERT_FILE} and ${CA_KEY_FILE} are required`,
      );
    }

    const authority = InternalCertificateAuthority.generateInMemory();
    const privateKeyPem = authority.privateKey.export({
      type: "pkcs8",
      format: "pem",
    });
    writeFileAtomic(keyPath, String(privateKeyPem), 0o600);
    writeFileAtomic(certPath, authority.certPemValue, 0o644);
    return new InternalCertificateAuthority(authority.certPemValue, authority.privateKey, {
      caDir,
    });
  }

  static createEphemeral(): InternalCertificateAuthority {
    return InternalCertificateAuthority.generateInMemory();
  }

  private static generateInMemory(): InternalCertificateAuthority {
    const { privateKey, publicKey } = generateEcKeyPair();
    const publicKeySpki = Buffer.from(
      publicKey.export({ type: "spki", format: "der" }),
    );
    const caSubject = encodeName(CA_COMMON_NAME, CA_ORGANIZATION);
    const now = Date.now();
    const certDer = signCertificate({
      issuerName: caSubject,
      subjectName: caSubject,
      subjectPublicKeySpki: publicKeySpki,
      issuerPrivateKey: privateKey,
      serial: randomSerial(),
      notBefore: new Date(now - 5 * 60 * 1000),
      notAfter: new Date(now + 10 * 365 * 24 * 60 * 60 * 1000),
      isCa: true,
    });
    return new InternalCertificateAuthority(
      toPemBlock("CERTIFICATE", certDer),
      privateKey,
      { caDir: null },
    );
  }

  issueCertificate(host: string): HostCertificate {
    const normalizedHost = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
    if (!normalizedHost) {
      throw new Error("Cannot issue a Sentinel certificate for an empty host");
    }
    const cached = this.leafCache.get(normalizedHost);
    if (cached) {
      return { certPem: cached.certPem, keyPem: cached.keyPem };
    }
    const { privateKey, publicKey } = generateEcKeyPair();
    const publicKeySpki = Buffer.from(
      publicKey.export({ type: "spki", format: "der" }),
    );
    const subject = sequence(
      set(sequence(oid("2.5.4.10"), utf8String(CA_ORGANIZATION))),
      set(sequence(oid("2.5.4.3"), utf8String(normalizedHost))),
    );
    const now = Date.now();
    const certDer = signCertificate({
      issuerName: this.caSubjectDer,
      subjectName: subject,
      subjectPublicKeySpki: publicKeySpki,
      issuerPrivateKey: this.privateKey,
      serial: randomSerial(),
      notBefore: new Date(now - 5 * 60 * 1000),
      notAfter: new Date(now + 30 * 24 * 60 * 60 * 1000),
      isCa: false,
      subjectAltName: subjectAltName(normalizedHost),
    });
    const certPem = toPemBlock("CERTIFICATE", certDer);
    const keyPem = String(
      privateKey.export({ type: "pkcs8", format: "pem" }),
    );
    const secureContext = tls.createSecureContext({
      key: keyPem,
      cert: certPem,
    });
    this.leafCache.set(normalizedHost, { certPem, keyPem, secureContext });
    return { certPem, keyPem };
  }

  secureContextFor(host: string): tls.SecureContext {
    const normalizedHost = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
    this.issueCertificate(normalizedHost);
    return this.leafCache.get(normalizedHost)!.secureContext;
  }
}
