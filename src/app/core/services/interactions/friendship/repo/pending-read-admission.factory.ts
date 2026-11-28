import { PendingReadAdmission } from './pending-read-admission';

export type PendingReadAdmissionPort = Pick<PendingReadAdmission, 'wait$'>;
export interface PendingReadAdmissionSelection {
  readonly admission: PendingReadAdmissionPort;
  readonly version: 1 | 2;
}
export function createPendingReadAdmission(document?: Document): PendingReadAdmissionSelection {
  return { admission: new PendingReadAdmission(document), version: 1 };
}
