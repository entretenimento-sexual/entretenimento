import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormGroup } from '@angular/forms';
import { debounceTime, tap } from 'rxjs/operators';

import { LocalDraftService } from 'src/app/core/services/drafts/local-draft.service';

type ProfileDraft = Record<string, string>;

const PROFILE_DRAFT_FIELDS = [
  'estado',
  'municipio',
  'orientation',
  'idade',
  'partner1Orientation',
  'partner2Orientation',
  'descricao',
  'publicDescriptionVisible',
] as const;

@Injectable()
export class ProfileEditDraftFacade {
  private readonly destroyRef = inject(DestroyRef);
  private draftReady = false;
  private draftKey = '';
  private draftEpoch: number | null = null;

  constructor(
    private readonly localDraft: LocalDraftService
  ) {}

  bind(
    form: FormGroup,
    uid: string,
    isSaving: () => boolean
  ): void {
    this.draftKey = `profile-edit:${String(uid ?? '').trim()}`;
    this.draftEpoch = this.localDraft.captureProfileEditSession(this.draftKey);
    this.draftReady = false;
    const boundKey = this.draftKey;
    const boundEpoch = this.draftEpoch;

    form.valueChanges
      .pipe(
        debounceTime(500),
        tap(() => {
          if (boundKey === this.draftKey && boundEpoch === this.draftEpoch &&
              this.localDraft.isProfileEditSessionCurrent(boundKey, boundEpoch)) {
            this.persist(form, isSaving());
          }
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  restore(form: FormGroup): void {
    if (this.draftReady || !this.draftKey) return;
    if (!this.localDraft.isProfileEditSessionCurrent(this.draftKey, this.draftEpoch)) {
      this.draftReady = true;
      return;
    }

    form.markAsPristine();
    const draft = this.localDraft.load<ProfileDraft>(this.draftKey);
    this.draftReady = true;

    if (!draft) return;

    const patch: Record<string, string | boolean> = {};

    PROFILE_DRAFT_FIELDS.forEach((field) => {
      if (typeof draft[field] === 'string') {
        patch[field] = field === 'publicDescriptionVisible'
          ? draft[field] === 'true'
          : draft[field];
      }
    });

    form.patchValue(patch, { emitEvent: true });
    form.markAsDirty();
  }

  hasUnsavedChanges(form: FormGroup, isSaving: boolean): boolean {
    return this.draftReady && form.dirty && !isSaving;
  }

  persist(form: FormGroup, isSaving: boolean): void {
    if (!this.hasUnsavedChanges(form, isSaving) ||
        !this.localDraft.isProfileEditSessionCurrent(this.draftKey, this.draftEpoch)) return;

    const rawValue = form.getRawValue();
    const draft: ProfileDraft = {};
    PROFILE_DRAFT_FIELDS.forEach((field) => {
      draft[field] = String(rawValue[field] ?? '');
    });
    this.localDraft.save(this.draftKey, draft);
  }

  discard(form: FormGroup): void {
    this.remove();
    form.markAsPristine();
  }

  clearAfterSave(form: FormGroup): void {
    this.remove();
    form.markAsPristine();
  }

  private remove(): void {
    if (!this.draftKey ||
        !this.localDraft.isProfileEditSessionCurrent(this.draftKey, this.draftEpoch)) return;
    this.localDraft.remove(this.draftKey);
  }
}
