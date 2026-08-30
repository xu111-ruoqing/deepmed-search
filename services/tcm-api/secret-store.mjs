import {
  chmod,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { access } from "node:fs/promises";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import path from "node:path";

const RUNTIME_DIR = path.resolve(
  process.env.TCM_RUNTIME_DIR || path.join(process.cwd(), ".runtime"),
);
const MASTER_KEY_PATH = path.join(RUNTIME_DIR, "tcm-master.key");
const SECRET_PATH = path.join(RUNTIME_DIR, "tcm-secrets.json");

async function exists(filePath) {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function ensureMasterKey() {
  await mkdir(RUNTIME_DIR, { recursive: true, mode: 0o700 });
  if (!(await exists(MASTER_KEY_PATH))) {
    await writeFile(MASTER_KEY_PATH, randomBytes(32), {
      mode: 0o600,
      flag: "wx",
    });
  }
  await chmod(MASTER_KEY_PATH, 0o600);
  const key = await readFile(MASTER_KEY_PATH);
  if (key.length !== 32) {
    throw new Error("TCM master key must be exactly 32 bytes");
  }
  return key;
}

function encrypt(value, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decrypt(payload, key) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(payload.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export class TcmSecretStore {
  async save(config) {
    const key = await ensureMasterKey();
    const record = {
      schema_version: "tcm.llm-secret.v0.1",
      provider: config.provider,
      base_url: config.base_url,
      model: config.model,
      key_hint: `${config.api_key.slice(0, 3)}••••${config.api_key.slice(-3)}`,
      encrypted_api_key: encrypt(config.api_key, key),
      updated_at: new Date().toISOString(),
    };
    const temporaryPath = `${SECRET_PATH}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(record, null, 2)}\n`, {
      mode: 0o600,
    });
    await rename(temporaryPath, SECRET_PATH);
    await chmod(SECRET_PATH, 0o600);
    return this.getMetadata();
  }

  async load() {
    if (!(await exists(SECRET_PATH))) return null;
    const [key, content] = await Promise.all([
      ensureMasterKey(),
      readFile(SECRET_PATH, "utf8"),
    ]);
    const record = JSON.parse(content);
    if (record.schema_version !== "tcm.llm-secret.v0.1") {
      throw new Error("Unsupported TCM secret schema");
    }
    return {
      provider: record.provider,
      base_url: record.base_url,
      model: record.model,
      api_key: decrypt(record.encrypted_api_key, key),
    };
  }

  async getMetadata() {
    if (!(await exists(SECRET_PATH))) {
      return { configured: false };
    }
    const record = JSON.parse(await readFile(SECRET_PATH, "utf8"));
    return {
      configured: true,
      provider: record.provider,
      base_url: record.base_url,
      model: record.model,
      key_hint: record.key_hint,
      updated_at: record.updated_at,
    };
  }

  async clear() {
    if (await exists(SECRET_PATH)) await unlink(SECRET_PATH);
    return { configured: false };
  }
}

export const secretPaths = {
  runtime_dir: RUNTIME_DIR,
  secret_path: SECRET_PATH,
  master_key_path: MASTER_KEY_PATH,
};
