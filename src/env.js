/* Settings from .env (or the environment). Values are never printed. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RUNS = path.join(ROOT, "runs");
export const CACHE = path.join(ROOT, ".cache");

const file = path.join(ROOT, ".env");
const fromFile = {};
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) fromFile[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export const SERPAPI_KEY = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || fromFile.SERPAPI_KEY || fromFile.SERPAPI_API_KEY || "";
export const MODEL = process.env.MODEL || fromFile.MODEL || "claude-opus-5-5";
