import { ModuleRef } from '@nestjs/core';
import { EventRepository } from 'src/repositories/event.repository.js';

export const registerEventListeners = (
  eventRepository: EventRepository,
  moduleRef: ModuleRef,
  listeners: (new (...args: any[]) => unknown)[],
) => {
  const scoped = Object.create(eventRepository, { moduleRef: { value: moduleRef } }) as EventRepository;
  EventRepository.prototype.setup.call(scoped, { services: listeners });
};
