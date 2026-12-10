import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { contextFromCls } from 'src/fork/audit/audit-context.js';
import { AuditContext } from 'src/fork/audit/audit-event.js';
import { AuditRecorder, DROPPED_EVENTS_METRIC } from 'src/fork/audit/audit-recorder.js';
import { AuditStream, createSinkSpecs } from 'src/fork/audit/audit-stream.js';
import { AuditEventInput } from 'src/fork/audit/audit.types.js';
import { getForkEnv } from 'src/fork/config/fork-env.js';
import { TelemetryRepository } from 'src/repositories/telemetry.repository.js';

const lostCheckIntervalMs = 60_000;
const shutdownTimeoutMs = 5000;

@Injectable()
export class ForkAuditService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('ForkAudit');
  private readonly recorder?: AuditRecorder;
  private timer?: NodeJS.Timeout;

  constructor(private moduleRef: ModuleRef) {
    const config = getForkEnv().audit;
    if (!config.enabled) {
      return;
    }

    const stream = new AuditStream(createSinkSpecs(config), {
      capacity: config.queueSize,
      onError: (sink, error) => this.recorder?.reportError(`sink ${sink}`, error),
    });
    this.recorder = new AuditRecorder(config, stream, this.logger, { onLost: (count) => this.countLost(count) });
  }

  get enabled() {
    return !!this.recorder;
  }

  onModuleInit() {
    if (!this.recorder) {
      return;
    }

    this.recorder.record({
      action: 'audit.start',
      outcome: 'success',
      details: { sinks: this.recorder.stream.sinks.map((sink) => sink.name), pid: process.pid },
    });
    this.timer = setInterval(() => this.recorder?.checkLost(), lostCheckIntervalMs).unref();
  }

  async onApplicationShutdown() {
    clearInterval(this.timer);
    if (!this.recorder) {
      return;
    }

    this.recorder.checkLost();
    await this.recorder.stream.close(shutdownTimeoutMs);
  }

  record(input: AuditEventInput): void {
    if (!this.recorder) {
      return;
    }

    try {
      this.recorder.record(input, contextFromCls());
    } catch (error) {
      this.reportError('record', error);
    }
  }

  recordWithContext(input: AuditEventInput, context: AuditContext): void {
    this.recorder?.record(input, context);
  }

  shouldRecordApiKeyUse(apiKeyId: string): boolean {
    return this.recorder?.apiKeyUsage.shouldRecord(apiKeyId, Date.now()) ?? false;
  }

  reportError(source: string, error: unknown) {
    this.recorder?.reportError(source, error);
  }

  private countLost(count: number) {
    try {
      this.moduleRef.get(TelemetryRepository, { strict: false }).api.addToCounter(DROPPED_EVENTS_METRIC, count, {
        description: 'Audit events dropped by a full or failing sink',
      });
    } catch {
      return;
    }
  }
}
