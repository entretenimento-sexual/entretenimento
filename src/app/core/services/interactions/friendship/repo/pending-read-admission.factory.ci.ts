import { environment } from 'src/environments/environment';
import { PendingReadAdmissionV2 } from './pending-read-admission-v2';
import type { PendingReadAdmission } from './pending-read-admission';

// Do not import the replaced module: the Angular replacement would self-resolve.
export type PendingReadAdmissionPort = Pick<PendingReadAdmission, 'wait$'>;
export interface PendingReadAdmissionSelection {
  readonly admission: PendingReadAdmissionPort;
  readonly version: 1 | 2;
}
export function createPendingReadAdmission(document?: Document): PendingReadAdmissionSelection {
  if (environment.production || !environment.useEmulators ||
      environment.firebase.projectId !== 'demo-entretenimento-media-e2e') {
    throw new Error('Transactional admission certification requires the disposable emulator project.');
  }
  return { admission: new PendingReadAdmissionV2(document), version: 2 };
}
