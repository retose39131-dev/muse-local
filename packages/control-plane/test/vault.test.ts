import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { loadMasterKey, parseMasterKey } from "../src/vault/master-key.js";
import { Vault, VaultDecryptionError } from "../src/vault/vault.js";
import {
  createTempDir,
  TEST_MASTER_KEY,
  TEST_MASTER_KEY_B64,
  type TempDir,
} from "./helpers.js";

describe("Vault master key loading", () => {
  let temp: TempDir;
  const originalMasterKey = process.env.MUSE_MASTER_KEY;
  const originalMasterKeyFile = process.env.MUSE_MASTER_KEY_FILE;

  beforeEach(async () => {
    temp = await createTempDir("master-key");
    delete process.env.MUSE_MASTER_KEY;
    delete process.env.MUSE_MASTER_KEY_FILE;
  });

  afterEach(async () => {
    if (originalMasterKey === undefined) delete process.env.MUSE_MASTER_KEY;
    else process.env.MUSE_MASTER_KEY = originalMasterKey;
    if (originalMasterKeyFile === undefined) delete process.env.MUSE_MASTER_KEY_FILE;
    else process.env.MUSE_MASTER_KEY_FILE = originalMasterKeyFile;
    await temp.cleanup();
  });

  it("fails clearly when no master key is configured", () => {
    expect(() => loadMasterKey({})).toThrow(/missing vault master key/i);
    expect(() => loadMasterKey({})).toThrow(
      /MUSE_MASTER_KEY or MUSE_MASTER_KEY_FILE/,
    );
  });

  it("loads a 32-byte base64 key from the environment", () => {
    expect(loadMasterKey({ MUSE_MASTER_KEY: TEST_MASTER_KEY_B64 })).toEqual(
      TEST_MASTER_KEY,
    );
  });

  it("loads a 32-byte key from a host-provided key file", async () => {
    const keyFile = path.join(temp.dir, "master.key");
    await writeFile(keyFile, `${TEST_MASTER_KEY_B64}\n`, { mode: 0o600 });
    expect(loadMasterKey({ MUSE_MASTER_KEY_FILE: keyFile })).toEqual(
      TEST_MASTER_KEY,
    );
  });

  it("reports an unreadable key file instead of generating a key", () => {
    const missing = path.join(temp.dir, "missing.key");
    expect(() => loadMasterKey({ MUSE_MASTER_KEY_FILE: missing })).toThrow(
      /master key file.*not readable/i,
    );
  });

  it("rejects keys that are not exactly 32 bytes", () => {
    const shortKey = Buffer.alloc(16, 7).toString("base64");
    expect(() => parseMasterKey(shortKey)).toThrow(/32 bytes/);
    expect(() => parseMasterKey("definitely-not-a-key")).toThrow(/32 bytes/);
  });

  it("accepts raw hex encoded 32-byte keys", () => {
    expect(parseMasterKey(TEST_MASTER_KEY.toString("hex"))).toEqual(
      TEST_MASTER_KEY,
    );
  });
});

describe("Vault AES-256-GCM encryption at rest", () => {
  let temp: TempDir;
  let handle: DatabaseHandle;

  beforeEach(async () => {
    temp = await createTempDir("vault");
    await mkdir(temp.dir, { recursive: true });
    handle = openDatabase({ dbPath: path.join(temp.dir, "muse.sqlite3") });
  });

  afterEach(async () => {
    handle.close();
    await temp.cleanup();
  });

  it("round-trips secrets without storing plaintext at rest", () => {
    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    const plaintext = "sk-ant-example-secret-令牌-🔐";

    vault.putSecret("model_provider", "anthropic", plaintext);

    expect(vault.getSecret("model_provider", "anthropic")).toBe(plaintext);
    expect(vault.listSecretNames("model_provider")).toEqual(["anthropic"]);

    const row = handle.sqlite
      .prepare(
        "select ciphertext, iv, auth_tag from vault_secrets where scope = ? and name = ?",
      )
      .get("model_provider", "anthropic") as
      | { ciphertext: string; iv: string; auth_tag: string }
      | undefined;
    expect(row).toBeDefined();
    expect(row?.ciphertext).not.toContain("sk-ant");
    expect(Buffer.from(row?.ciphertext ?? "", "base64").toString("utf8")).not.toContain(
      "sk-ant",
    );
    expect(row?.iv.length).toBeGreaterThan(0);
    expect(row?.auth_tag.length).toBeGreaterThan(0);
  });

  it("uses a fresh IV for every write of the same plaintext", () => {
    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    vault.putSecret("model_provider", "openai", "same-secret");
    const first = handle.sqlite
      .prepare("select iv, ciphertext from vault_secrets where name = 'openai'")
      .get() as { iv: string; ciphertext: string };

    vault.putSecret("model_provider", "openai", "same-secret");
    const second = handle.sqlite
      .prepare("select iv, ciphertext from vault_secrets where name = 'openai'")
      .get() as { iv: string; ciphertext: string };

    expect(second.iv).not.toBe(first.iv);
    expect(second.ciphertext).not.toBe(first.ciphertext);
    expect(vault.getSecret("model_provider", "openai")).toBe("same-secret");
  });

  it("refuses to decrypt with the wrong master key", () => {
    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    vault.putSecret("connector", "google.refresh_token", "refresh-secret");

    const wrongVault = new Vault(handle.db, Buffer.alloc(32, 9));
    expect(() =>
      wrongVault.getSecret("connector", "google.refresh_token"),
    ).toThrow(VaultDecryptionError);
  });

  it("detects tampered ciphertext and cross-entry AAD swaps", () => {
    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    vault.putSecret("connector", "gmail", "gmail-secret");
    vault.putSecret("connector", "calendar", "calendar-secret");

    const gmail = handle.sqlite
      .prepare("select ciphertext, iv, auth_tag from vault_secrets where name = 'gmail'")
      .get() as { ciphertext: string; iv: string; auth_tag: string };

    handle.sqlite
      .prepare(
        "update vault_secrets set ciphertext = ?, iv = ?, auth_tag = ? where name = 'calendar'",
      )
      .run(gmail.ciphertext, gmail.iv, gmail.auth_tag);

    expect(() => vault.getSecret("connector", "calendar")).toThrow(
      VaultDecryptionError,
    );

    const bytes = Buffer.from(gmail.ciphertext, "base64");
    const lastIndex = bytes.length - 1;
    bytes[lastIndex] = (bytes[lastIndex] ?? 0) ^ 0xff;
    handle.sqlite
      .prepare("update vault_secrets set ciphertext = ? where name = 'gmail'")
      .run(bytes.toString("base64"));
    expect(() => vault.getSecret("connector", "gmail")).toThrow(
      VaultDecryptionError,
    );
  });

  it("deletes secrets permanently", () => {
    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    vault.putSecret("connector", "mcp.token", "token-value");
    expect(vault.deleteSecret("connector", "mcp.token")).toBe(true);
    expect(vault.getSecret("connector", "mcp.token")).toBeNull();
    expect(vault.deleteSecret("connector", "mcp.token")).toBe(false);
  });
});
