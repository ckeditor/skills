/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import upath from 'upath';

// The history is a folder with one subfolder for each recorded batch: `runs/<id>/summary.json` and `runs/<id>/report.md`.
// CI keeps it in a private repository and records only the automatic batches on `master`. The transcripts are not in
// the history: they are in the artifacts of the CircleCI job.

export const SUMMARY_SCHEMA_VERSION = 1;

const RECORDED_DIRECTORY = 'runs';

/**
 * Reads the recorded batches, the oldest first.
 *
 * @param {string} dir
 * @returns {Promise<Array<object>>}
 */
export async function loadHistory( dir ) {
	const runsDir = upath.join( dir, RECORDED_DIRECTORY );
	const summaries = [];
	let entries = [];

	try {
		entries = await fs.readdir( runsDir, { withFileTypes: true } );
	} catch {
		return summaries;
	}

	for ( const entry of entries.filter( entry => entry.isDirectory() ) ) {
		try {
			const summary = JSON.parse( await fs.readFile( upath.join( runsDir, entry.name, 'summary.json' ), 'utf8' ) );

			if ( summary.schemaVersion === SUMMARY_SCHEMA_VERSION ) {
				summaries.push( summary );
			}
		} catch {
			// A folder without a valid summary is not a recorded batch.
		}
	}

	return summaries.sort( ( a, b ) => a.createdAt.localeCompare( b.createdAt ) );
}

/**
 * Returns the latest complete batch with the same baseline key that ran an arm itself (not from an earlier batch).
 *
 * @param {Array<object>} history From `loadHistory()`.
 * @param {string} key
 * @param {string} arm
 * @returns {object|null}
 */
export function findLatestRun( history, key, arm ) {
	return history.findLast( summary => summary.key === key && summary.complete && summary.arms[ arm ]?.source === 'run' ) ?? null;
}

/**
 * Writes the summary and the report of a batch into the history.
 *
 * @param {string} dir
 * @param {object} summary
 * @param {string} report The Markdown report.
 * @returns {Promise<string>} The folder of the batch in the history, relative to the history folder.
 */
export async function recordRun( dir, summary, report ) {
	const path = upath.join( RECORDED_DIRECTORY, summary.id );

	await fs.mkdir( upath.join( dir, path ), { recursive: true } );
	await fs.writeFile( upath.join( dir, path, 'summary.json' ), JSON.stringify( summary, null, '\t' ) + '\n' );
	await fs.writeFile( upath.join( dir, path, 'report.md' ), report );

	return path;
}
