// api/src/controllers/event.controller.ts
import { Request, Response } from "express";
import { z } from "zod";
import { EventService } from "../services/event.service";
import { createLogger } from "../../../shared/src/utils/logger";

const logger = createLogger("event-controller");

const CreateEventSchema = z.object({
  type: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9._:-]+$/, "Event type must be alphanumeric with . _ : - allowed"),
  payload: z.record(z.string(), z.unknown()).default({}),
  source: z.string().max(64).optional(),
});

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
  status: z.enum(["QUEUED", "PROCESSING", "SUCCESS", "FAILED", "DEAD_LETTERED"]).optional(),
  type: z.string().max(128).optional(),
});

export class EventController {
  async create(req: Request, res: Response): Promise<void> {
    const body = CreateEventSchema.parse(req.body);
    const result = await new EventService(res.locals.apiKeyId).create(body);
    logger.info("POST /events", { eventId: result.id, type: body.type });
    res.status(202).json({
      id: result.id,
      jobId: result.jobId,
      status: "QUEUED",
      message: "Event accepted and queued for processing.",
    });
  }

  async getById(req: Request, res: Response): Promise<void> {
    const event = await new EventService(res.locals.apiKeyId).getById(req.params.id);
    res.json(event);
  }

  async list(req: Request, res: Response): Promise<void> {
    const query = ListQuerySchema.parse(req.query);
    const result = await new EventService(res.locals.apiKeyId).list(query);
    res.json(result);
  }

  async getMetrics(_req: Request, res: Response): Promise<void> {
    const metrics = await new EventService(res.locals.apiKeyId).getMetrics();
    res.json(metrics);
  }

  async getChartData(req: Request, res: Response): Promise<void> {
    const window = z.coerce.number().int().min(5).max(1440).default(60).parse(req.query.window);
    const data = await new EventService(res.locals.apiKeyId).getChartData(window);
    res.json(data);
  }

  async retry(req: Request, res: Response): Promise<void> {
    const result = await new EventService(res.locals.apiKeyId).retry(req.params.id);
    res.json({ message: "Event queued for retry.", jobId: result.jobId });
  }

  async replay(req: Request, res: Response): Promise<void> {
    const result = await new EventService(res.locals.apiKeyId).replay(req.params.id);
    res.status(202).json({
      id: result.id,
      jobId: result.jobId,
      status: "QUEUED",
      message: "Replay event created and queued.",
    });
  }

  async getTimeline(req: Request, res: Response): Promise<void> {
    const data = await new EventService(res.locals.apiKeyId).getTimeline(req.params.id);
    res.json(data);
  }

  async getReplayChain(req: Request, res: Response): Promise<void> {
    const data = await new EventService(res.locals.apiKeyId).getReplayChain(req.params.id);
    res.json(data);
  }
}

export const eventController = new EventController();
