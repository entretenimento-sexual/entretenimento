// src/app/core/components/global-network-status/global-network-status.component.ts
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
} from '@angular/core';
import { Observable, combineLatest, concat, of, timer } from 'rxjs';
import {
  distinctUntilChanged,
  map,
  pairwise,
  shareReplay,
  startWith,
  switchMap,
} from 'rxjs/operators';

import { GlobalActivityService } from '../../services/network/global-activity.service';
import { NetworkStatusService } from '../../services/network/network-status.service';

interface GlobalNetworkStatusVm {
  offline: boolean;
  reconnected: boolean;
  slowOperation: boolean;
}

const RECONNECTED_NOTICE_DURATION_MS = 4_000;

@Component({
  selector: 'app-global-network-status',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './global-network-status.component.html',
  styleUrls: ['./global-network-status.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GlobalNetworkStatusComponent {
  private readonly networkStatus = inject(NetworkStatusService);
  private readonly activity = inject(GlobalActivityService);

  // Derive both flags from one transition, so combineLatest cannot briefly
  // publish a reconnect notice from an earlier connectivity cycle.
  private readonly connectivity$ = this.networkStatus.isOffline$.pipe(
    startWith(null),
    pairwise(),
    switchMap(([previous, current]) => {
      const offline = current === true;
      const connected = { offline, reconnected: false };

      if (previous !== true || offline) return of(connected);

      return concat(
        of({ offline: false, reconnected: true }),
        timer(RECONNECTED_NOTICE_DURATION_MS).pipe(map(() => connected))
      );
    })
  );

  readonly vm$: Observable<GlobalNetworkStatusVm> = combineLatest([
    this.connectivity$,
    this.activity.isSlow$,
  ]).pipe(
    map(([connectivity, slowOperation]) => ({
      ...connectivity,
      slowOperation,
    })),
    distinctUntilChanged(
      (previous, current) =>
        previous.offline === current.offline &&
        previous.reconnected === current.reconnected &&
        previous.slowOperation === current.slowOperation
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );
}
