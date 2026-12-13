import { createHash } from "node:crypto";

// Only high-entropy, randomly generated bearer tokens should be configured.
// Keep this format in sync with the legacy credential migration.
export function apiKeyId(token: string): string {
  return "sha256:" + createHash("sha256").update(token).digest("hex");
}

export const tokenPattern = /^[A-Za-z0-9._~-]{32,256}$/;
