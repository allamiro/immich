import type { HelmetOptions } from 'helmet';

type CspOptions = Exclude<NonNullable<HelmetOptions['contentSecurityPolicy']>, boolean>;
export type CspDirectives = NonNullable<CspOptions['directives']>;

export const restrictiveCspDirectives: CspDirectives = {
  'default-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
  'frame-ancestors': ["'none'"],
  sandbox: [],
};
