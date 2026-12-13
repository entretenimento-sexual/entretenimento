/** Presentation-only defaults. Never mutate stored profile URLs or authorization. */
export const DEFAULT_PROFILE_AVATAR = 'assets/profile-avatar-placeholder.svg';

export function resolveProfileAvatarSource(value: string | null | undefined): string {
  const source = String(value ?? '').trim();
  // Migrate only the local placeholder aliases, never a remote real photo.
  return !source || /^(?:\/|\.\/)?assets\/imagem-padrao\.webp$/.test(source)
    ? DEFAULT_PROFILE_AVATAR
    : source;
}
