import { Request, Response, NextFunction } from "express";
import { config } from "../config";
import { apiKeyId, tokenPattern } from "../../../shared/src/utils/apiKey";

// The map is bounded by the number of configured keys, even under invalid traffic.
const windows = new Map<string, { expires: number; count: number }>();

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  res.set("Cache-Control", "no-store");
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? "")?.[1];
  const owner = token && tokenPattern.test(token) ? apiKeyId(token) : undefined;

  if (!owner || !config.auth.keyIds.has(owner)) {
    res.set("WWW-Authenticate", "Bearer");
    res.status(401).json({ error: "Unauthorized", message: "A valid bearer token is required." });
    return;
  }

  const now = Date.now();
  let window = windows.get(owner);
  if (!window || now >= window.expires) {
    window = { expires: now + 60_000, count: 0 };
    windows.set(owner, window);
  }
  if (++window.count > config.auth.requestsPerMinute) {
    res.set("Retry-After", String(Math.ceil((window.expires - now) / 1000)));
    res.status(429).json({ error: "Too Many Requests", message: "Request limit reached. Try again shortly." });
    return;
  }

  res.locals.apiKeyId = owner;
  next();
}
