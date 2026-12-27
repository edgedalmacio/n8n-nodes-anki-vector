// Prepares a GitHub release in release/: the files for the install zip, and the notes
// from CHANGELOG.md. Fails if the tag, package version and changelog do not agree.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const tag = process.argv[2];
if (tag && tag !== `v${version}`) {
	throw new Error(`Tag ${tag} does not match package version ${version}`);
}

const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).slice(1);
const section = sections.find((text) => text.split('\n', 1)[0].trim() === version);
const notes = section?.slice(section.indexOf('\n')).trim();
if (!notes) throw new Error(`CHANGELOG.md has no notes for ${version}`);

rmSync('release', { recursive: true, force: true });
mkdirSync('release/files', { recursive: true });
cpSync('dist', 'release/files/vector-sdk', {
	recursive: true,
	filter: (file) =>
		!/\.(map|d\.ts|tsbuildinfo)$/.test(file) && path.basename(file) !== 'package.json',
});
for (const item of ['README.md', 'CHANGELOG.md', 'LICENSE.md', 'examples']) {
	cpSync(item, `release/files/${item}`, { recursive: true });
}
writeFileSync('release/notes.md', `${notes}\n`);
console.log(`Prepared ${version}`);
