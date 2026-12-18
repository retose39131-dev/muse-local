import { readFileSync } from "node:fs";

export class MasterKeyError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MasterKeyError";
  }
}

/**
 * Parses a 32-byte Vault master key encoded as either base64/base64url or hex.
 * No key is ever generated implicitly: the Owner supplies it from the host.
 */
export function parseMasterKey(raw: string, source = "Vault master key"): Buffer {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new MasterKeyError(`${source} is empty`);
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    throw new MasterKeyError(
      `${source} is invalid: expected a 32-byte base64 or hex key`,
    );
  }

  const decoded = Buffer.from(normalized, "base64");
  const canonical = decoded.toString("base64").replace(/=+$/, "");
  if (
    decoded.length !== 32 ||
    canonical !== normalized.replace(/=+$/, "")
  ) {
    throw new MasterKeyError(
      `${source} is invalid: expected exactly 32 bytes (256 bits)`,
    );
  }
  return decoded;
}

export function loadMasterKey(
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  const inline = env.MUSE_MASTER_KEY?.trim();
  if (inline) {
    return parseMasterKey(inline, "MUSE_MASTER_KEY");
  }

  const keyFile = env.MUSE_MASTER_KEY_FILE?.trim();
  if (keyFile) {
    let raw: string;
    try {
      raw = readFileSync(keyFile, "utf8");
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new MasterKeyError(
        `Vault master key file is not readable: ${keyFile} (${reason})`,
        { cause: error },
      );
    }
    return parseMasterKey(raw, `Vault master key file ${keyFile}`);
  }

  throw new MasterKeyError(
    "Missing Vault master key: set MUSE_MASTER_KEY or MUSE_MASTER_KEY_FILE to a host-provided 32-byte key",
  );
}
