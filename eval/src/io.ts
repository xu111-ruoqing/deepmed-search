import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export async function readJson<T>(path: string): Promise<T> {
  const content = await readFile(resolve(path), "utf8");
  return JSON.parse(content) as T;
}

export async function readJsonLines<T>(path: string): Promise<T[]> {
  const content = await readFile(resolve(path), "utf8");
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      try {
        return JSON.parse(line) as T;
      } catch (error) {
        throw new Error(`${path} 第 ${index + 1} 行不是合法 JSON: ${String(error)}`);
      }
    });
}

export async function writeJson(path: string, value: unknown): Promise<void> {
  const target = resolve(path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export async function writeText(path: string, value: string): Promise<void> {
  const target = resolve(path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, value, "utf8");
}

export async function writeJsonLines(path: string, values: unknown[]): Promise<void> {
  const content = values.map((value) => JSON.stringify(value)).join("\n");
  await writeText(path, `${content}${content ? "\n" : ""}`);
}

export async function sha256File(path: string): Promise<string> {
  const content = await readFile(resolve(path));
  return createHash("sha256").update(content).digest("hex");
}

export function parseCliArgs(args: string[]): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 1) {
    const item = args[index];
    if (!item.startsWith("--")) continue;
    const key = item.slice(2);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) {
      parsed[key] = "true";
    } else {
      parsed[key] = value;
      index += 1;
    }
  }
  return parsed;
}
