import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { appState } from "@openkeep/db";
import { eq } from "drizzle-orm";

import { AppConfigService } from "../config/app-config.service";
import { DatabaseService } from "../db/database.service";
import { MetricsService, type MetricsSnapshot } from "./metrics.service";

const STATE_KEY = "metrics.worker";
const PUBLISH_INTERVAL_MS = 10_000;

/**
 * Carries what the worker process measured to `GET /api/metrics`, which only
 * the API process serves. The worker adds its numbers to one stored total, so
 * restarts and several workers keep the counters growing.
 */
@Injectable()
export class WorkerMetricsStore {
  constructor(@Inject(DatabaseService) private readonly databaseService: DatabaseService) {}

  async add(snapshot: MetricsSnapshot): Promise<void> {
    await this.databaseService.db.transaction(async (tx) => {
      await tx.insert(appState).values({ key: STATE_KEY, value: {} }).onConflictDoNothing();
      const [row] = await tx
        .select({ value: appState.value })
        .from(appState)
        .where(eq(appState.key, STATE_KEY))
        .for("update");
      const totals = new MetricsService();
      totals.add(row!.value);
      totals.add(snapshot);
      await tx
        .update(appState)
        .set({ value: { ...totals.drain() }, updatedAt: new Date() })
        .where(eq(appState.key, STATE_KEY));
    });
  }

  async read(): Promise<Partial<MetricsSnapshot>> {
    const [row] = await this.databaseService.db
      .select({ value: appState.value })
      .from(appState)
      .where(eq(appState.key, STATE_KEY));
    return row?.value ?? {};
  }
}

@Injectable()
export class WorkerMetricsPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerMetricsPublisher.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(AppConfigService) private readonly configService: AppConfigService,
    @Inject(MetricsService) private readonly metricsService: MetricsService,
    @Inject(WorkerMetricsStore) private readonly store: WorkerMetricsStore,
  ) {}

  onModuleInit(): void {
    if (this.configService.get("SKIP_EXTERNAL_INIT")) {
      return;
    }
    this.timer = setInterval(() => void this.publish(), PUBLISH_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      await this.publish();
    }
  }

  async publish(): Promise<void> {
    const snapshot = this.metricsService.drain();
    if (Object.keys(snapshot.counters).length + Object.keys(snapshot.durations).length === 0) {
      return;
    }
    try {
      await this.store.add(snapshot);
    } catch (error) {
      this.metricsService.add(snapshot);
      this.logger.warn(`Worker metrics were not stored, trying again later: ${String(error)}`);
    }
  }
}
