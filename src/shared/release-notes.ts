import type { GithubQueryFailure, GithubQueryMethod } from './github-query.js';

export const releasesUrl = 'https://github.com/IKUNHEIHIE/covro/releases';

export function releaseNotesUrl(version: string) {
  return `${releasesUrl}/tag/${encodeURIComponent(`v${version}`)}`;
}

export type ReleaseNotes = { version: string; url: string; method: GithubQueryMethod } & (
  | { state: 'available'; body: string }
  | { state: 'empty' }
  | { state: 'missing' }
  | { state: 'error'; reason: GithubQueryFailure }
);
