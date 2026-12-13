import type { api, Event, ChartPoint, TimelineStep } from "../lib/api";

type Outcome = "SUCCESS" | "FAILED" | "DEAD_LETTERED";
const iso = (ms: number) => new Date(ms).toISOString();
const failed = (e: Event) => e.status === "FAILED" || e.status === "DEAD_LETTERED";

function sample(n: number): [string, Event["payload"]] {
  const userId = `usr_${9000 + n}`;
  const orderId = `ord_${42000 + n}`;
  const amount = ((n * 791) % 20000 + 999) / 100;
  switch (n % 6) {
    case 0: return ["order.created", { orderId, userId, amount, currency: "USD" }];
    case 1: return ["user.signup", { userId, email: `visitor${n}@example.com`, plan: "pro" }];
    case 2: return ["payment.processed", { transactionId: `txn_${n}`, amount, currency: "USD" }];
    case 3: return ["order.shipped", { orderId, trackingId: `TRK${80301 + n}` }];
    case 4: return ["inventory.updated", { sku: `SKU-${500 + n}`, delta: n % 19 - 8 }];
    default: return ["session.started", { userId, device: n % 4 === 1 ? "mobile" : "desktop" }];
  }
}

// Advance on reads instead of scheduling background jobs. Closing the tab discards everything.
export function createDemoApi(now = Date.now): Pick<typeof api, "events"> {
  const rows: Event[] = [];
  const pending = new Map<string, { start: number; end: number; outcome: Outcome }>();
  let sequence = 0;

  function enqueue(type: string, payload: Event["payload"], at: number, outcome: Outcome, replayOf: string | null = null) {
    const id = crypto.randomUUID();
    const time = iso(at);
    const event: Event = {
      id, type, payload, source: replayOf ? "replay" : "demo", replayOf, replayCount: 0,
      createdAt: time, updatedAt: time, queuedAt: time, jobId: id, attempts: 0,
      processingStartedAt: null, processedAt: null, errorMessage: null, status: "QUEUED", logs: [],
    };
    rows.unshift(event);
    if (rows.length > 500) pending.delete(rows.pop()!.id);
    pending.set(id, { start: at + 1200, end: at + 3400, outcome });
    return { id, jobId: id, status: event.status };
  }

  function generate(at: number) {
    const n = ++sequence;
    const [type, payload] = sample(n);
    const outcome = n % 12 === 10 ? "DEAD_LETTERED" : n % 12 === 8 ? "FAILED" : "SUCCESS";
    enqueue(type, payload, at, outcome);
  }

  const initial = now();
  for (let i = 49; i >= 0; i--) {
    const age = i < 2 ? i * 2000 : Math.floor(i / 3) * 175000 + i * 7000;
    generate(initial - age);
  }
  let next = initial + 8000;

  function advance() {
    const time = now();
    // Don't flood the stream when a background tab resumes.
    if (time >= next) {
      generate(time);
      next = time + 8000;
    }
    for (const event of rows) {
      const job = pending.get(event.id);
      if (!job || time < job.start) continue;
      const log = (message: string, durationMs: number | null) => event.logs!.push({
        id: crypto.randomUUID(), eventId: event.id, attempt: event.attempts,
        status: event.status, createdAt: event.updatedAt, message, durationMs,
      });
      while (time >= job.start) {
        if (event.status === "QUEUED") {
          event.status = "PROCESSING";
          event.attempts++;
          event.processingStartedAt = event.updatedAt = iso(job.start);
          log("Processing started", null);
        }
        if (time < job.end) break;
        const again = job.outcome === "DEAD_LETTERED" && event.attempts < 3;
        event.status = again ? "FAILED" : job.outcome;
        event.updatedAt = iso(job.end);
        event.errorMessage = failed(event) ? "Simulated downstream timeout" : null;
        log(event.errorMessage ?? "Processed successfully", job.end - job.start);
        if (!again) {
          event.processedAt = event.updatedAt;
          pending.delete(event.id);
          break;
        }
        job.start = job.end + 1000 * event.attempts;
        job.end = job.start + 1200;
        event.status = "QUEUED";
        event.queuedAt = event.updatedAt;
        event.processingStartedAt = null;
      }
    }
  }

  function find(id: string) {
    advance();
    const event = rows.find(row => row.id === id);
    if (!event) throw new Error("Event no longer in demo history.");
    return event;
  }

  return { events: {
    async create(type, payload) {
      advance();
      return enqueue(type, payload, now(), type === "user.signup" && !payload.email ? "DEAD_LETTERED" : "SUCCESS");
    },
    async list({ page = 1, pageSize = 20, status, type }) {
      advance();
      const filtered = rows.filter(e => (!status || e.status === status) && (!type || e.type === type));
      page = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
      const data = filtered.slice((page - 1) * pageSize, page * pageSize);
      return { data: structuredClone(data), page, pageSize, total: filtered.length };
    },
    async get(id) { return structuredClone(find(id)); },
    async retry(id) {
      const event = find(id);
      if (!failed(event)) throw new Error("Only failed events can be retried.");
      const at = now();
      const jobId = crypto.randomUUID();
      Object.assign(event, { jobId, status: "QUEUED", updatedAt: iso(at), queuedAt: iso(at),
        processedAt: null, processingStartedAt: null, errorMessage: null });
      pending.set(id, { start: at + 1200, end: at + 3400, outcome: "SUCCESS" });
      return { jobId, message: "Retry queued" };
    },
    async replay(id) {
      const original = find(id);
      original.replayCount++;
      original.updatedAt = iso(now());
      return { ...enqueue(original.type, original.payload, now(), "SUCCESS", id), message: "Replay queued" };
    },
    async replayChain(id) {
      return structuredClone({ original: find(id), replays: rows.filter(e => e.replayOf === id).reverse() });
    },
    async timeline(id) {
      const event = structuredClone(find(id));
      const steps: TimelineStep[] = [
        { label: "Created", timestamp: event.createdAt, durationMs: null, status: "done" },
        { label: "Queued", timestamp: event.createdAt, durationMs: 0, status: "done" },
      ];
      for (const log of event.logs!) {
        const running = log.status === "PROCESSING";
        const error = log.status === "FAILED" || log.status === "DEAD_LETTERED";
        steps.push({
          label: running ? `Attempt ${log.attempt} started` : error ? "Attempt failed" : "Completed",
          status: error ? "error" : running && log.createdAt === event.processingStartedAt && event.status === "PROCESSING" ? "active" : "done",
          timestamp: log.createdAt, durationMs: log.durationMs,
        });
      }
      if (event.status === "QUEUED" && event.attempts) {
        steps.push({ label: "Retry queued", timestamp: event.queuedAt, durationMs: null, status: "active" });
      }
      const totalDurationMs = event.processedAt ? Date.parse(event.processedAt) - Date.parse(event.createdAt) : null;
      return { event, steps, totalDurationMs };
    },
    async metrics() {
      advance();
      const count = (status: Event["status"]) => rows.filter(e => e.status === status).length;
      const success = count("SUCCESS");
      const finished = success + rows.filter(failed).length;
      return { total: rows.length, queued: count("QUEUED"), processing: count("PROCESSING"),
        success, failed: count("FAILED"), deadLettered: count("DEAD_LETTERED"),
        successRate: finished ? Math.round(100 * success / finished) : 0 };
    },
    async charts(windowMinutes = 60) {
      advance();
      const buckets = new Map<string, ChartPoint>();
      for (const event of rows) {
        if (Date.parse(event.createdAt) < now() - windowMinutes * 60000) continue;
        const timestamp = event.createdAt.slice(0, 16);
        const point = buckets.get(timestamp) ?? { timestamp, count: 0, failed: 0 };
        point.count++;
        if (failed(event)) point.failed++;
        buckets.set(timestamp, point);
      }
      return { windowMinutes, points: [...buckets.values()].reverse() };
    },
  } };
}
