import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface EncryptedValue {
  ciphertext: string;
  nonce: string;
  tag: string;
  keyVersion: number;
}

export function loadOrCreateMasterKey(dataDir: string, envKey?: string): Promise<Buffer> {
  if (envKey && envKey.trim()) {
    const raw = envKey.trim();
    const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (buf.length !== 32) {
      throw new Error("STUDIO_MASTER_KEY must decode to exactly 32 bytes (64 hex chars or base64)");
    }
    return Promise.resolve(buf);
  }
  return ensureLocalMasterKey(dataDir);
}

async function ensureLocalMasterKey(dataDir: string): Promise<Buffer> {
  await mkdir(dataDir, { recursive: true });
  const keyPath = path.join(dataDir, ".master.key");
  if (existsSync(keyPath)) {
    const hex = (await readFile(keyPath, "utf8")).trim();
    const buf = Buffer.from(hex, "hex");
    if (buf.length === 32) return buf;
  }
  const key = randomBytes(32);
  await writeFile(keyPath, key.toString("hex"), { encoding: "utf8", mode: 0o600 });
  return key;
}

export function encryptSecret(plaintext: string, masterKey: Buffer): EncryptedValue {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey, nonce);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: enc.toString("base64"),
    nonce: nonce.toString("base64"),
    tag: tag.toString("base64"),
    keyVersion: 1,
  };
}

export function decryptSecret(value: EncryptedValue, masterKey: Buffer): string {
  const decipher = createDecipheriv("aes-256-gcm", masterKey, Buffer.from(value.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  const dec = Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]);
  return dec.toString("utf8");
}

export function maskSecret(plaintext: string): string {
  if (plaintext.length <= 6) {
    return "•".repeat(Math.max(4, plaintext.length));
  }
  const prefix = plaintext.slice(0, 3);
  const suffix = plaintext.slice(-3);
  return `${prefix}••••${suffix}`;
}

export function generateSidecarToken(): string {
  return `sc_${randomBytes(24).toString("base64url")}`;
}

export function verifyToken(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
