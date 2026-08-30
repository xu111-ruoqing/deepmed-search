import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("TCM secret store encrypts API keys outside DeepMed storage", async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "tcm-secret-test-"));
  process.env.TCM_RUNTIME_DIR = runtimeDir;
  const { TcmSecretStore, secretPaths } = await import(
    `../secret-store.mjs?test=${Date.now()}`
  );
  const store = new TcmSecretStore();
  const plaintext = "sk-test-plaintext-must-not-leak";
  try {
    const metadata = await store.save({
      provider: "openai-compatible",
      base_url: "https://example.test/v1",
      model: "test-model",
      api_key: plaintext,
    });
    assert.equal(metadata.configured, true);
    assert.equal(metadata.api_key, undefined);

    const disk = await readFile(secretPaths.secret_path, "utf8");
    assert.equal(disk.includes(plaintext), false);
    const loaded = await store.load();
    assert.equal(loaded.api_key, plaintext);
    assert.equal(secretPaths.runtime_dir, runtimeDir);
  } finally {
    delete process.env.TCM_RUNTIME_DIR;
    await rm(runtimeDir, { recursive: true, force: true });
  }
});
