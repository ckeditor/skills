/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import upath from 'upath';
import { EVALS_DIRECTORY } from './suite.js';

// Harbor resolves a `${NAME}` or `${NAME:-default}` template in `task.toml` from the environment of the host.
const TEMPLATE_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}/g;

// A shorter value can be a part of normal text, so it is not removed.
const MINIMUM_SECRET_LENGTH = 8;

/**
 * Returns the variables of the host that the tasks need, from the templates in their `task.toml` files. For example, a
 * task that uses a license key names it in `[environment].env`: `CKEDITOR_LICENSE_KEY = "${CKEDITOR_LICENSE_KEY}"`.
 *
 * @param {Array<string>} tasks
 * @param {string} [tasksDir]
 * @returns {Promise<Map<string, Array<string>>>} The tasks of each variable.
 */
export async function readTaskSecrets( tasks, tasksDir = upath.join( EVALS_DIRECTORY, 'tasks' ) ) {
	const secrets = new Map();

	for ( const task of tasks ) {
		const config = await fs.readFile( upath.join( tasksDir, task, 'task.toml' ), 'utf8' );

		for ( const [ , name ] of config.matchAll( TEMPLATE_PATTERN ) ) {
			secrets.set( name, [ ...( secrets.get( name ) ?? [] ), task ] );
		}
	}

	return secrets;
}

/**
 * Replaces the values of the secret variables with `[REDACTED:<name>]` in each text file of a folder, also in the
 * transcripts. CI uploads the reports and the transcripts as public artifacts, so no secret value must stay in them.
 *
 * @param {string} dir
 * @param {Array<string>} names The names of the secret variables. A variable that is not set is skipped.
 * @param {object} [env]
 * @returns {Promise<number>} The number of the changed files.
 */
export async function redactSecrets( dir, names, env = process.env ) {
	const secrets = [ ...new Set( names ) ]
		.map( name => ( { name, value: env[ name ] } ) )
		.filter( ( { value } ) => typeof value === 'string' && value.length >= MINIMUM_SECRET_LENGTH )
		// A longer value first, in case one secret contains another.
		.sort( ( a, b ) => b.value.length - a.value.length );
	let changedFiles = 0;

	if ( !secrets.length ) {
		return changedFiles;
	}

	for ( const entry of await fs.readdir( dir, { recursive: true, withFileTypes: true } ) ) {
		if ( !entry.isFile() ) {
			continue;
		}

		const path = upath.join( entry.parentPath, entry.name );
		const content = await fs.readFile( path );

		// A file with a NUL byte is binary, for example an image.
		if ( content.includes( 0 ) ) {
			continue;
		}

		let text = content.toString( 'utf8' );
		const original = text;

		for ( const { name, value } of secrets ) {
			text = text.replaceAll( value, `[REDACTED:${ name }]` );
		}

		if ( text !== original ) {
			await fs.writeFile( path, text );
			changedFiles++;
		}
	}

	return changedFiles;
}
