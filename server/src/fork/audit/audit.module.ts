import { Global, Logger, MiddlewareConsumer, Module, NestModule, OnModuleInit } from '@nestjs/common';
import { APP_INTERCEPTOR, ModuleRef } from '@nestjs/core';
import { registerEventListeners } from 'src/fork/audit/audit-events.js';
import { ForkAuditInterceptor, ForkAuditMiddleware } from 'src/fork/audit/audit-http.js';
import { ForkAuditListener } from 'src/fork/audit/audit.listener.js';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';
import { EventRepository } from 'src/repositories/event.repository.js';

@Global()
@Module({
  providers: [ForkAuditService, ForkAuditListener, { provide: APP_INTERCEPTOR, useClass: ForkAuditInterceptor }],
  exports: [ForkAuditService],
})
export class ForkAuditModule implements NestModule, OnModuleInit {
  constructor(
    private moduleRef: ModuleRef,
    private audit: ForkAuditService,
  ) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(ForkAuditMiddleware).forRoutes('/');
  }

  onModuleInit() {
    if (!this.audit.enabled) {
      return;
    }

    try {
      const eventRepository = this.moduleRef.get(EventRepository, { strict: false });
      registerEventListeners(eventRepository, this.moduleRef, [ForkAuditListener]);
    } catch (error) {
      new Logger('ForkAudit').debug(`Audit event listeners not registered: ${error}`);
    }
  }
}
