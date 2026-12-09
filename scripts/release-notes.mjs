import { existsSync, readFileSync } from 'node:fs';
import { Plugin } from 'release-it';

/** Releases with .github/release-notes/<version>.md as the changelog entry, when that file exists. */
export default class ReleaseNotes extends Plugin {
  bump(version) {
    const file = `.github/release-notes/${version}.md`;
    if (!existsSync(file)) return;
    const today = new Date().toISOString().slice(0, 10);
    const notes = readFileSync(file, 'utf8').trim();
    this.config.setContext({
      changelog: notes.replace(/^(## .*)$/m, `$1 (${today})`),
    });
    this.log.info(`Using the release notes in ${file}`);
  }
}
