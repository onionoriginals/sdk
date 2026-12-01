import { describe, test, expect } from 'bun:test';
import { site, developers } from '../content';
import sdk from '../../../../packages/sdk/package.json';

/**
 * npm's `latest` for @originals/sdk is the current release (6.2.0 when this was
 * written, 30 November 2026), so a plain `npm install @originals/sdk` gives a
 * developer the released SDK. The `next` tag still points at 3.0.0-next.1, an
 * old pre-release with no `./og` export, so the install line must never use it.
 *
 * The version note names the version this page is built from, read from
 * packages/sdk/package.json, so a release (the Version Packages PR) changes it
 * without breaking these checks.
 */
describe('install line names the version the page actually describes', () => {
  test('the install command is a plain, untagged install of latest', () => {
    expect(site.install.trim()).toBe('npm install @originals/sdk');
  });

  test('it never installs the stale next tag', () => {
    expect(site.install).not.toContain('@next');
  });

  test('the note names the SDK version this page is built from, and says the install is the latest release', () => {
    expect(developers.versionNote).toContain(`versioned ${sdk.version}`);
    expect(developers.versionNote.toLowerCase()).toContain('latest release');
    expect(developers.versionNote).toContain('`next`');
  });

  test('the SDK this page is built from is at least the first release with the ./og export (6.2.0)', () => {
    const [major, minor] = sdk.version.split('.').map(Number);
    expect(major > 6 || (major === 6 && minor >= 2)).toBe(true);
  });
});
