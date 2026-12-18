/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findLatestRun, loadHistory, recordRun, SUMMARY_SCHEMA_VERSION } from '../../../evals/scripts/lib/history.js';

function makeSummary( id, createdAt, overrides = {} ) {
	return {
		schemaVersion: SUMMARY_SCHEMA_VERSION,
		id,
		createdAt,
		commit: 'abc',
		key: 'k1',
		complete: true,
		arms: { 'skill': { source: 'run' }, 'no-skill': { source: 'run' } },
		trials: [],
		...overrides
	};
}

describe( 'evals/scripts/lib/history', () => {
	let tempDir;

	beforeEach( async () => {
		tempDir = await fs.mkdtemp( upath.join( os.tmpdir(), 'evals-history-' ) );
	} );

	afterEach( async () => {
		await fs.rm( tempDir, { recursive: true, force: true } );
	} );

	it( 'should record the summary and the report of a batch, and read the recorded batches, the oldest first', async () => {
		expect( await recordRun( tempDir, makeSummary( 'b', '2026-12-02T00:00:00Z' ), '# B' ) ).to.equal( 'runs/b' );
		expect( await recordRun( tempDir, makeSummary( 'a', '2026-12-01T00:00:00Z' ), '# A' ) ).to.equal( 'runs/a' );
		await fs.mkdir( upath.join( tempDir, 'runs', 'broken' ) );

		const history = await loadHistory( tempDir );

		expect( history.map( summary => summary.id ) ).to.deep.equal( [ 'a', 'b' ] );
		expect( await fs.readFile( upath.join( tempDir, 'runs', 'a', 'report.md' ), 'utf8' ) ).to.equal( '# A' );
		expect( await fs.readdir( upath.join( tempDir, 'runs', 'a' ) ) ).to.deep.equal( [ 'report.md', 'summary.json' ] );
	} );

	it( 'should return an empty history for a folder without runs', async () => {
		expect( await loadHistory( upath.join( tempDir, 'missing' ) ) ).to.deep.equal( [] );
	} );

	describe( 'findLatestRun()', () => {
		const history = [
			makeSummary( 'old', '2026-12-01T00:00:00Z' ),
			makeSummary( 'reused', '2026-12-02T00:00:00Z', { arms: { 'skill': { source: 'run' }, 'no-skill': { source: 'recorded', run: 'old' } } } ),
			makeSummary( 'incomplete', '2026-12-03T00:00:00Z', { complete: false } ),
			makeSummary( 'other-key', '2026-12-04T00:00:00Z', { key: 'k2' } )
		];

		it( 'should return the latest complete run with the same key that ran the arm', () => {
			expect( findLatestRun( history, 'k1', 'skill' ).id ).to.equal( 'reused' );
			expect( findLatestRun( history, 'k1', 'no-skill' ).id ).to.equal( 'old' );
			expect( findLatestRun( history, 'k2', 'skill' ).id ).to.equal( 'other-key' );
		} );

		it( 'should return null without a comparable run', () => {
			expect( findLatestRun( history, 'k3', 'skill' ) ).to.equal( null );
		} );
	} );
} );
