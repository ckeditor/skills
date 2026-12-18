/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import upath from 'upath';

// The trajectory has the whole conversation in the same format for each agent. When a run has it, the bundle leaves out
// the other files of the agent, which have the same conversation again (for example the transcript of Claude Code).
const TRAJECTORY_PATH = 'agent/trajectory.json';

// Without a trajectory, the bundle keeps the files of the agent, but not the copies of the skills and the caches.
const EXCLUDED_TRIAL_PATHS = [
	'agent/sessions/skills',
	'agent/sessions/plugins',
	'agent/sessions/backups',
	'agent/sessions/statsig',
	'agent/sessions/debug',
	'agent/sessions/shell-snapshots'
];

// A larger file is left out, so that one run cannot make the artifacts of a job much larger.
const MAX_FILE_SIZE = 5 * 1024 * 1024;

/**
 * Writes the bundle of a batch, which CI uploads as the artifacts of the job: the report, the summary, the logs of
 * Harbor, and the files of each run that a person needs to understand it (the trajectory, the project after the run,
 * and the output of the verifier). The bundle keeps the paths of the output folder, so the links of the report work
 * in it.
 *
 * @param {object} options
 * @param {string} options.outDir The output folder of the batch.
 * @param {string} options.bundleDir
 * @param {string} options.report The Markdown report.
 * @param {string} options.reportHtml The HTML report.
 * @param {object} options.summary
 * @returns {Promise<Array<string>>} The files that the bundle left out because of their size.
 */
export async function writeBundle( { outDir, bundleDir, report, reportHtml, summary } ) {
	const skippedFiles = [];

	await fs.rm( bundleDir, { recursive: true, force: true } );
	await fs.mkdir( upath.join( bundleDir, 'jobs' ), { recursive: true } );
	await fs.writeFile( upath.join( bundleDir, 'report.md' ), report );
	await fs.writeFile( upath.join( bundleDir, 'report.html' ), reportHtml );
	await fs.writeFile( upath.join( bundleDir, 'summary.json' ), JSON.stringify( summary, null, '\t' ) + '\n' );

	for ( const entry of await fs.readdir( upath.join( outDir, 'jobs' ), { withFileTypes: true } ) ) {
		if ( entry.isFile() && entry.name.endsWith( '.log' ) ) {
			await fs.copyFile( upath.join( outDir, 'jobs', entry.name ), upath.join( bundleDir, 'jobs', entry.name ) );
		}
	}

	for ( const trial of summary.trials ) {
		const source = upath.join( outDir, trial.dir );
		const hasTrajectory = await fs.access( upath.join( source, TRAJECTORY_PATH ) ).then( () => true, () => false );

		await fs.cp( source, upath.join( bundleDir, trial.dir ), {
			recursive: true,
			filter: async path => {
				const relative = upath.relative( source, path );

				if ( hasTrajectory && relative.startsWith( 'agent/' ) && relative !== TRAJECTORY_PATH ) {
					return false;
				}

				if ( EXCLUDED_TRIAL_PATHS.some( excluded => relative === excluded || relative.startsWith( `${ excluded }/` ) ) ) {
					return false;
				}

				const stats = await fs.lstat( path );

				if ( stats.isSymbolicLink() ) {
					return false;
				}

				if ( stats.isFile() && stats.size > MAX_FILE_SIZE ) {
					skippedFiles.push( upath.join( trial.dir, relative ) );

					return false;
				}

				return true;
			}
		} );
	}

	return skippedFiles;
}
