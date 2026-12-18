/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';

/**
 * Adds the variables of a `.env` file to `process.env`. A variable that is already set keeps its value.
 *
 * @param {string} path
 * @returns {Promise<void>}
 */
export async function loadEnvFile( path ) {
	for ( const line of ( await fs.readFile( path, 'utf8' ) ).split( /\r?\n/ ) ) {
		const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec( line );

		if ( match && process.env[ match[ 1 ] ] === undefined ) {
			process.env[ match[ 1 ] ] = match[ 2 ].replace( /^(['"])(.*)\1$/, '$2' );
		}
	}
}
