// api/src/config/index.ts
import { apiKeyId, tokenPattern } from "../../../shared/src/utils/apiKey";

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

function parseCsv(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

function configuredKeys() {
  const keys = parseCsv(requireEnv("API_KEYS"));
  if (!keys.length || keys.some(key => !tokenPattern.test(key))) {
    throw new Error("API_KEYS must contain random tokens of 32–256 URL-safe characters each.");
  }
  return new Set(keys.map(apiKeyId));
}

const requestsPerMinute = Number(process.env.REQUESTS_PER_MINUTE ?? 300);
if (!Number.isSafeInteger(requestsPerMinute) || requestsPerMinute < 1) {
  throw new Error("REQUESTS_PER_MINUTE must be a positive integer.");
}

export const config = {
  env: process.env.NODE_ENV || "development",

  corsOrigins: parseCsv(process.env.CORS_ORIGINS ?? ""),

  port: parseInt(process.env.PORT || "3000", 10),

  redis: {
    url: requireEnv("REDIS_URL"),
  },

  auth: {
    keyIds: configuredKeys(),
    requestsPerMinute,
  },

  queue: {
    defaultJobOptions: {
      removeOnComplete: 500,
      removeOnFail: 500,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 },
    },
  },
} as const;
