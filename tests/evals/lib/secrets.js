/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readTaskSecrets, redactSecrets } from '../../../evals/scripts/lib/secrets.js';

// A dummy license key. The real key comes with the first scenario with premium features.
const DUMMY_KEY = 'eyJhbGciOiJFUzI1NiJ9.dummy-license-key.signature';

describe( 'evals/scripts/lib/secrets', () => {
	let tempDir;

	beforeEach( async () => {
		tempDir = await fs.mkdtemp( upath.join( os.tmpdir(), 'evals-secrets-' ) );
	} );

	afterEach( async () => {
		await fs.rm( tempDir, { recursive: true, force: true } );
	} );

	describe( 'readTaskSecrets()', () => {
		it( 'should return the variables that the templates of the tasks name', async () => {
			await fs.mkdir( upath.join( tempDir, 'premium' ) );
			await fs.mkdir( upath.join( tempDir, 'free' ) );
			await fs.writeFile( upath.join( tempDir, 'premium', 'task.toml' ), [
				'[environment]',
				'env = { CKEDITOR_LICENSE_KEY = "${CKEDITOR_LICENSE_KEY}", MODE = "${MODE:-default}" }'
			].join( '\n' ) );
			await fs.writeFile( upath.join( tempDir, 'free', 'task.toml' ), '[environment]\ncpus = 1\n' );

			const secrets = await readTaskSecrets( [ 'premium', 'free' ], tempDir );

			expect( [ ...secrets ] ).to.deep.equal( [ [ 'CKEDITOR_LICENSE_KEY', [ 'premium' ] ], [ 'MODE', [ 'premium' ] ] ] );
		} );

		it( 'should find no variables in the tasks of the suite, because none of them has premium features', async () => {
			expect( ( await readTaskSecrets( [ 's1-react-blog', 'trigger-explicit-blog' ] ) ).size ).to.equal( 0 );
		} );
	} );

	describe( 'redactSecrets()', () => {
		it( 'should remove the value of a secret variable from each text file, also from nested transcripts', async () => {
			await fs.mkdir( upath.join( tempDir, 'jobs', 's1', 'trial', 'agent' ), { recursive: true } );
			await fs.writeFile( upath.join( tempDir, 'jobs', 's1', 'trial', 'agent', 'trajectory.json' ), JSON.stringify( {
				steps: [ { message: `I set licenseKey: '${ DUMMY_KEY }' in the config.` } ]
			} ) );
			await fs.writeFile( upath.join( tempDir, 'jobs', 's1.log' ), `env CKEDITOR_LICENSE_KEY=${ DUMMY_KEY }\n` );
			await fs.writeFile( upath.join( tempDir, 'jobs', 'clean.txt' ), 'No secret.' );

			const changed = await redactSecrets( tempDir, [ 'CKEDITOR_LICENSE_KEY' ], { CKEDITOR_LICENSE_KEY: DUMMY_KEY } );

			expect( changed ).to.equal( 2 );

			for ( const file of [ 'jobs/s1/trial/agent/trajectory.json', 'jobs/s1.log', 'jobs/clean.txt' ] ) {
				expect( await fs.readFile( upath.join( tempDir, file ), 'utf8' ) ).to.not.contain( DUMMY_KEY );
			}

			expect( await fs.readFile( upath.join( tempDir, 'jobs', 's1.log' ), 'utf8' ) )
				.to.equal( 'env CKEDITOR_LICENSE_KEY=[REDACTED:CKEDITOR_LICENSE_KEY]\n' );
		} );

		it( 'should not change binary files', async () => {
			const binary = Buffer.concat( [ Buffer.from( [ 0 ] ), Buffer.from( DUMMY_KEY ) ] );

			await fs.writeFile( upath.join( tempDir, 'image.png' ), binary );

			expect( await redactSecrets( tempDir, [ 'KEY' ], { KEY: DUMMY_KEY } ) ).to.equal( 0 );
			expect( await fs.readFile( upath.join( tempDir, 'image.png' ) ) ).to.deep.equal( binary );
		} );

		it( 'should skip the variables that are not set or too short to be a secret', async () => {
			await fs.writeFile( upath.join( tempDir, 'a.txt' ), 'GPL and more text.' );

			expect( await redactSecrets( tempDir, [ 'MISSING', 'SHORT' ], { SHORT: 'GPL' } ) ).to.equal( 0 );
			expect( await fs.readFile( upath.join( tempDir, 'a.txt' ), 'utf8' ) ).to.equal( 'GPL and more text.' );
		} );
	} );
} );
