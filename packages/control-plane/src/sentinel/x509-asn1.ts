import {
  createHash,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import net from "node:net";

const ECDSA_WITH_SHA256_OID = "1.2.840.10045.4.3.2";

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

export function encodeName(
  commonName: string,
  organization: string,
): Buffer {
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

export function parseIpv6Bytes(address: string): Buffer | null {
  const withoutZone = address.split("%")[0] ?? address;
  if (!withoutZone.includes(":")) return null;
  const halves = withoutZone.split("::");
  if (halves.length > 2) return null;
  const parseGroups = (part: string, allowTrailingIpv4: boolean): number[] | null => {
    if (!part) return [];
    const pieces = part.split(":");
    const groups: number[] = [];
    for (let index = 0; index < pieces.length; index += 1) {
      const piece = pieces[index]!;
      const isLast = index === pieces.length - 1;
      if (allowTrailingIpv4 && isLast && piece.includes(".")) {
        if (!net.isIPv4(piece)) return null;
        const octets = piece.split(".").map((octet) => Number(octet));
        if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
          return null;
        }
        groups.push((octets[0]! << 8) | octets[1]!);
        groups.push((octets[2]! << 8) | octets[3]!);
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) return null;
      groups.push(Number.parseInt(piece, 16));
    }
    return groups;
  };
  const head = parseGroups(halves[0] ?? "", halves.length === 1);
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? "", true) : [];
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

export function subjectAltName(host: string): Buffer {
  const normalized = host.trim().toLowerCase();
  const ipVersion = net.isIP(normalized);
  if (ipVersion === 4) {
    const octets = normalized.split(".").map((part) => Number(part));
    return sequence(tlv(0x87, Buffer.from(octets)));
  }
  if (ipVersion === 6) {
    const bytes = parseIpv6Bytes(normalized);
    if (!bytes) {
      throw new Error(`Invalid IPv6 SubjectAltName literal: ${normalized}`);
    }
    return sequence(tlv(0x87, bytes));
  }
  return sequence(tlv(0x82, Buffer.from(normalized, "ascii")));
}

function algorithmIdentifier(): Buffer {
  return sequence(oid(ECDSA_WITH_SHA256_OID));
}

export function toPemBlock(label: string, der: Buffer): string {
  const base64 = der.toString("base64");
  const lines = base64.match(/.{1,64}/g) ?? [base64];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

export function randomSerial(): Buffer {
  const serial = randomBytes(16);
  serial[0] = (serial[0] ?? 0) & 0x7f;
  if ((serial[0] ?? 0) === 0) serial[0] = 1;
  return integerFromPositiveBytes(serial);
}

export interface SignCertificateInput {
  issuerName: Buffer;
  subjectName: Buffer;
  subjectPublicKeySpki: Buffer;
  issuerPrivateKey: KeyObject;
  serial: Buffer;
  notBefore: Date;
  notAfter: Date;
  isCa: boolean;
  subjectAltName?: Buffer | null;
}

export function signCertificate(input: SignCertificateInput): Buffer {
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
