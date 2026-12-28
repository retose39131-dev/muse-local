import {
  X509Certificate,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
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
import path from "node:path";
import tls from "node:tls";
import {
  encodeName,
  randomSerial,
  signCertificate,
  subjectAltName,
  toPemBlock,
} from "./x509-asn1.js";

const CA_COMMON_NAME = "Muse Sentinel Local Root CA";
const CA_ORGANIZATION = "Muse Local";
const CA_CERT_FILE = "ca.crt";
const CA_KEY_FILE = "ca-key.pem";

function normalizeCertificateHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, "");
}

function generateEcKeyPair(): { privateKey: KeyObject; publicKey: KeyObject } {
  return generateKeyPairSync("ec", { namedCurve: "prime256v1" });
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
      return new InternalCertificateAuthority(certPem, privateKey, { caDir });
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
    const normalizedHost = normalizeCertificateHost(host);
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
    const now = Date.now();
    const certDer = signCertificate({
      issuerName: this.caSubjectDer,
      subjectName: encodeName(normalizedHost, CA_ORGANIZATION),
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
    const normalizedHost = normalizeCertificateHost(host);
    this.issueCertificate(normalizedHost);
    return this.leafCache.get(normalizedHost)!.secureContext;
  }
}
