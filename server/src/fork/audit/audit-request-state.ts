import { AuditDetails } from 'src/fork/audit/audit.types.js';

export type AuditRequestState = {
  handled: boolean;
  response?: unknown;
  previousIsAdmin?: boolean;
  details: AuditDetails;
};

const states = new WeakMap<object, AuditRequestState>();

export const getAuditRequestState = (req: object): AuditRequestState => {
  let state = states.get(req);
  if (!state) {
    state = { handled: false, details: {} };
    states.set(req, state);
  }
  return state;
};
