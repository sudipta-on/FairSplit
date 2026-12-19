/**
 * Avatar images bundled with the app. Vite picks up every image at build time:
 *   src/assets/avatars/*.png             → "pk-<file name>", anyone can choose it
 *   src/assets/avatars/moderators/*.png  → "pm-<file name>", offered only to moderators
 * The server refuses a "pm-" avatar for anyone who isn't a moderator. Once chosen, an avatar shows
 * beside that person's name for everyone, like any other.
 */
const everyone = import.meta.glob<string>('/src/assets/avatars/*.{png,webp,jpg,jpeg,svg,gif}', {
  eager: true,
  query: '?url',
  import: 'default',
});
const moderators = import.meta.glob<string>('/src/assets/avatars/moderators/*.{png,webp,jpg,jpeg,svg,gif}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const NAME = /^[a-z0-9][a-z0-9-]{0,38}$/;

function entries(files: Record<string, string>, prefix: 'pk' | 'pm') {
  return Object.entries(files).flatMap(([path, url]) => {
    const stem =
      path
        .split('/')
        .pop()
        ?.replace(/\.[^.]+$/, '') ?? '';
    return NAME.test(stem) ? [[`${prefix}-${stem}`, url] as const] : [];
  });
}

const general = entries(everyone, 'pk');
const moderatorOnly = entries(moderators, 'pm');

export const PACK: ReadonlyMap<string, string> = new Map([...general, ...moderatorOnly]);

/** Avatars anyone can choose. */
export const PACK_IDS = general.map(([id]) => id).sort();
/** Avatars only moderators are offered. */
export const MODERATOR_PACK_IDS = moderatorOnly.map(([id]) => id).sort();

export function packUrl(id: string | null | undefined): string | undefined {
  return id ? PACK.get(id) : undefined;
}
