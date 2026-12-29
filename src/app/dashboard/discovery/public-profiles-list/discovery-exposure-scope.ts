import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { DiscoveryExposureScope } from './discovery-card-exposure.directive';

// R4.9: deliberately no default provider, storage or production activation.
export const DISCOVERY_EXPOSURE_SCOPE = new InjectionToken<Observable<DiscoveryExposureScope | null>>(
  'Discovery exposure scope'
);
