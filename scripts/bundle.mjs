// Bundle the gRPC and JPEG libraries into the two modules that use them, so the
// published package has no runtime dependencies. Everything else stays as compiled.
import { build } from 'esbuild';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const shared = 'nodes/Vector/shared';
const packages = new Set();
for (const name of ['grpc', 'jpeg']) {
	const outfile = `dist/${shared}/${name}.js`;
	const { metafile } = await build({
		entryPoints: [`${shared}/${name}.ts`],
		outfile,
		allowOverwrite: true,
		bundle: true,
		platform: 'node',
		target: 'node20',
		metafile: true,
	});
	rmSync(`${outfile}.map`, { force: true });
	for (const input of Object.keys(metafile.inputs)) {
		const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
		if (match) packages.add(match[1]);
	}
}

const notices = ['Third-party software bundled in this package.'];
for (const dir of [...packages].sort()) {
	const { name, version, license } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
	const files = readdirSync(dir).filter((file) => /^(licen[cs]e|notice)([.-]|$)/i.test(file));
	if (!files.length) throw new Error(`Missing license file for ${name}`);
	notices.push(`${name} ${version} (${license})`);
	for (const file of files) notices.push(readFileSync(`${dir}/${file}`, 'utf8').trim());
}
// The JPEG decoder keeps its own Apache-2.0 notice in its source header.
notices.push(
	'The JPEG decoder in jpeg-js is Copyright 2011 notmasteryet, licensed under the Apache License 2.0.',
	readFileSync('scripts/Apache-2.0.txt', 'utf8').trim(),
);
writeFileSync('dist/THIRD-PARTY-NOTICES.txt', `${notices.join('\n\n')}\n`);
