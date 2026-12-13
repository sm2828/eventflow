// api/src/middleware/errorHandler.ts
import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { createLogger } from "../../../shared/src/utils/logger";

const logger = createLogger("error-handler");

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code?: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  // Zod validation errors
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "Validation Error",
      message: "Invalid request payload",
      details: err.issues.map((e) => ({
        field: e.path.join("."),
        message: e.message,
      })),
    });
    return;
  }

  // Application errors (expected)
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.code || "Error",
      message: err.message,
    });
    return;
  }

  // Body parser errors may contain fragments of the original request.
  const parserError = err as Error & { type?: string; status?: number };
  if (parserError.type && parserError.status && [400, 413, 415].includes(parserError.status)) {
    res.status(parserError.status).json({ error: "Invalid request body" });
    return;
  }

  // Unexpected errors
  logger.error("Unhandled error", {
    error: err.name,
    method: req.method,
  });

  res.status(500).json({
    error: "Internal Server Error",
    message: "An unexpected error occurred.",
  });
}
