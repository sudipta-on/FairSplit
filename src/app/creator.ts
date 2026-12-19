/**
 * Who made FairSplit, for the "Created by" line at the foot of every page. Set VITE_CREATOR_GITHUB
 * (a GitHub username, no @) in .env.local; until then the line shows the name below without a link.
 */
const raw = (import.meta.env.VITE_CREATOR_GITHUB as string | undefined)?.trim().replace(/^@/, '') ?? '';

/** GitHub usernames: letters, digits and single hyphens, up to 39 characters. */
const GITHUB_USER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export const creator = {
  name: 'Sudipta Majumder',
  github: GITHUB_USER.test(raw) ? raw : null,
} as const;
