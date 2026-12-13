import "express-async-errors";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import eventsRouter from "./routes/events";
import healthRouter from "./routes/health";
import { errorHandler } from "./middleware/errorHandler";
import { config } from "./config";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  app.use("/", healthRouter);
  app.use("/events", eventsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not Found", message: "Route does not exist." });
  });

  app.use(errorHandler);

  return app;
}
