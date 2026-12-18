/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeBundle } from '../../../evals/scripts/lib/bundle.js';

describe( 'evals/scripts/lib/bundle', () => {
	let tempDir, outDir, bundleDir;

	beforeEach( async () => {
		tempDir = await fs.mkdtemp( upath.join( os.tmpdir(), 'evals-bundle-' ) );
		outDir = upath.join( tempDir, 'out' );
		bundleDir = upath.join( outDir, 'bundle' );

		const files = {
			'jobs/s1.log': 'Harbor log',
			'jobs/s1.json': '{}',
			'jobs/s1/t1/result.json': '{}',
			'jobs/s1/t1/agent/trajectory.json': '{}',
			'jobs/s1/t1/agent/sessions/projects/-app/session.jsonl': '{}',
			'jobs/s1/t1/agent/sessions/skills/ckeditor/SKILL.md': '# Skill',
			'jobs/s1/t1/agent/sessions/plugins/store/a.json': '{}',
			'jobs/s1/t1/artifacts/app/src/App.jsx': 'export default 1;',
			'jobs/s1/t1/verifier/post-check.json': '{}',
			'jobs/s1/t1/agent/claude-code.txt': '{}',
			'jobs/s1/t2/result.json': '{}',
			'jobs/s1/t2/agent/codex.txt': '{}',
			'jobs/s1/t2/agent/sessions/skills/ckeditor/SKILL.md': '# Skill',
			'arms/skill/skills/ckeditor/SKILL.md': '# Skill'
		};

		for ( const [ path, content ] of Object.entries( files ) ) {
			await fs.mkdir( upath.dirname( upath.join( outDir, path ) ), { recursive: true } );
			await fs.writeFile( upath.join( outDir, path ), content );
		}

		await fs.writeFile( upath.join( outDir, 'jobs/s1/t2/agent.txt' ), Buffer.alloc( 6 * 1024 * 1024 ) );
	} );

	afterEach( async () => {
		await fs.rm( tempDir, { recursive: true, force: true } );
	} );

	async function listFiles( dir ) {
		return ( await fs.readdir( dir, { recursive: true, withFileTypes: true } ) )
			.filter( entry => entry.isFile() )
			.map( entry => upath.relative( dir, upath.join( entry.parentPath, entry.name ) ) )
			.sort();
	}

	it( 'should keep the report, the summary, the logs, and the useful files of each run, at the paths of the batch', async () => {
		const summary = { trials: [ { dir: 'jobs/s1/t1' }, { dir: 'jobs/s1/t2' } ] };
		const skipped = await writeBundle( { outDir, bundleDir, report: '# Report', reportHtml: '<h1>Report</h1>', summary } );

		// The run t1 has a trajectory, so the bundle has no other files of its agent. The run t2 has none, so the bundle
		// keeps the log of its agent, but not the copies of the skills.
		expect( await listFiles( bundleDir ) ).to.deep.equal( [
			'jobs/s1.log',
			'jobs/s1/t1/agent/trajectory.json',
			'jobs/s1/t1/artifacts/app/src/App.jsx',
			'jobs/s1/t1/result.json',
			'jobs/s1/t1/verifier/post-check.json',
			'jobs/s1/t2/agent/codex.txt',
			'jobs/s1/t2/result.json',
			'report.html',
			'report.md',
			'summary.json'
		] );
		expect( skipped ).to.deep.equal( [ 'jobs/s1/t2/agent.txt' ] );
		expect( await fs.readFile( upath.join( bundleDir, 'report.md' ), 'utf8' ) ).to.equal( '# Report' );
	} );
} );
