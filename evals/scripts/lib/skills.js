/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import upath from 'upath';
import { EVALS_DIRECTORY } from './suite.js';

export const REPOSITORY_DIRECTORY = upath.join( EVALS_DIRECTORY, '..' );

const SKILLS_DIRECTORY = 'skills';

/**
 * Copies the skills of a Git ref, or of the working tree (`worktree`), into `<target>/skills/`.
 *
 * @param {object} options
 * @param {string} options.ref A Git ref or `worktree`.
 * @param {string} options.target
 * @returns {Promise<{dir: string, commit: string, dirty: boolean}>} The folder of the skills, the commit, and whether
 * the skills have changes that are not committed.
 */
export async function exportSkills( { ref, target } ) {
	const dir = upath.join( target, SKILLS_DIRECTORY );

	await fs.rm( target, { recursive: true, force: true } );
	await fs.mkdir( target, { recursive: true } );

	if ( ref === 'worktree' ) {
		await fs.cp( upath.join( REPOSITORY_DIRECTORY, SKILLS_DIRECTORY ), dir, { recursive: true } );

		return {
			dir,
			commit: git( [ 'rev-parse', 'HEAD' ] ),
			dirty: git( [ 'status', '--porcelain', '--', SKILLS_DIRECTORY ] ) !== ''
		};
	}

	const commit = git( [ 'rev-parse', '--verify', `${ ref }^{commit}` ] );
	const archive = upath.join( target, 'skills.tar' );

	git( [ 'archive', '--format=tar', `--output=${ archive }`, commit, SKILLS_DIRECTORY ] );
	run( 'tar', [ '-xf', archive, '-C', target ] );
	await fs.rm( archive );

	return { dir, commit, dirty: false };
}

/**
 * Runs Git in the repository and returns its trimmed output.
 *
 * @param {Array<string>} args
 * @returns {string}
 */
export function git( args ) {
	return run( 'git', [ '-C', REPOSITORY_DIRECTORY, ...args ] ).trim();
}

function run( command, args ) {
	const { status, stdout, stderr, error } = spawnSync( command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 } );

	if ( error || status !== 0 ) {
		throw new Error( `\`${ command } ${ args.join( ' ' ) }\` failed: ${ error?.message ?? stderr.trim() }` );
	}

	return stdout;
}
