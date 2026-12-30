import { Global, Module } from "@nestjs/common";

import { MetricsService } from "./metrics.service";
import { WorkerMetricsStore } from "./worker-metrics.service";

@Global()
@Module({
  providers: [MetricsService, WorkerMetricsStore],
  exports: [MetricsService, WorkerMetricsStore],
})
export class MetricsModule {}
