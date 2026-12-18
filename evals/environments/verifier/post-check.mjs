/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/*

Usage (in the verifier container):
node /opt/post-check/post-check.mjs <project folder>

Installs the dependencies of the project from its lockfile, builds it, serves the build, and opens it in Chromium.
Then it examines that a CKEditor 5 editor mounts, is not read-only, and that the console shows no errors.

It writes the `build` and `mount` rewards (1 or 0) to `/logs/verifier/reward.json`, and the details to
`/logs/verifier/post-check.json`. A failed step gives the reward 0, not an error, so that only a crash of this script
makes the run incomplete.

`npm ci` runs no install scripts, because the agent chose the dependencies. The verifier container reaches only the npm
registry.

*/

import { spawnSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';

const VERIFIER_DIRECTORY = '/logs/verifier';
const STEP_TIMEOUT = 300_000;
const CONTENT_TYPES = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.woff2': 'font/woff2'
};

const project = resolve( process.argv[ 2 ] ?? '/app' );
const result = { build: build(), mount: null };

if ( result.build.ok ) {
	result.mount = await mount( join( project, 'dist' ) );
}

await writeFile( join( VERIFIER_DIRECTORY, 'post-check.json' ), JSON.stringify( result, null, '\t' ) + '\n' );
await writeFile( join( VERIFIER_DIRECTORY, 'reward.json' ), JSON.stringify( {
	build: result.build.ok ? 1 : 0,
	mount: result.mount?.ok ? 1 : 0
} ) + '\n' );

console.log( JSON.stringify( result, null, '\t' ) );

function run( command, args ) {
	const start = Date.now();
	const { status, stdout, stderr, error } = spawnSync( command, args, {
		cwd: project,
		encoding: 'utf8',
		timeout: STEP_TIMEOUT,
		maxBuffer: 64 * 1024 * 1024
	} );

	return {
		ok: status === 0,
		seconds: Math.round( ( Date.now() - start ) / 1000 ),
		outputTail: `${ stdout ?? '' }${ stderr ?? '' }${ error ? String( error ) : '' }`.slice( -2000 )
	};
}

function build() {
	const install = run( 'npm', [ 'ci', '--ignore-scripts', '--no-audit', '--no-fund' ] );

	if ( !install.ok ) {
		return { step: 'install', ...install };
	}

	return { step: 'build', ...run( 'npm', [ 'run', 'build' ] ) };
}

// Serves the build like a static host. An unknown path gets `index.html`, as in a single-page app.
function serve( root ) {
	const server = createServer( async ( request, response ) => {
		let file = resolve( root, '.' + decodeURIComponent( new URL( request.url, 'http://localhost' ).pathname ) );

		if ( file !== root && !file.startsWith( root + sep ) ) {
			response.writeHead( 403 ).end();

			return;
		}

		try {
			if ( ( await stat( file ) ).isDirectory() ) {
				file = join( file, 'index.html' );
			}
		} catch {
			file = join( root, 'index.html' );
		}

		try {
			const body = await readFile( file );

			response.writeHead( 200, { 'content-type': CONTENT_TYPES[ extname( file ) ] ?? 'application/octet-stream' } ).end( body );
		} catch {
			response.writeHead( 404 ).end();
		}
	} );

	return new Promise( done => server.listen( 0, '127.0.0.1', () => done( server ) ) );
}

async function mount( root ) {
	const server = await serve( root );
	const browser = await chromium.launch();
	const page = await browser.newPage();
	const errors = [];
	const warnings = [];

	page.on( 'console', message => {
		if ( message.type() === 'error' ) {
			errors.push( message.text().slice( 0, 300 ) );
		} else if ( message.type() === 'warning' ) {
			warnings.push( message.text().slice( 0, 300 ) );
		}
	} );
	page.on( 'pageerror', error => errors.push( String( error ).slice( 0, 300 ) ) );

	try {
		await page.goto( `http://127.0.0.1:${ server.address().port }/`, { waitUntil: 'load', timeout: 30_000 } );
		await page.waitForSelector( '.ck-editor__editable', { timeout: 15_000 } ).catch( () => {} );

		// CKEditor 5 sets `ckeditorInstance` on each editable element.
		const editor = await page.evaluate( () => {
			const editable = document.querySelector( '.ck-editor__editable' );
			const instance = editable?.ckeditorInstance;

			if ( !instance ) {
				return { editableFound: Boolean( editable ), instanceFound: false };
			}

			return {
				editableFound: true,
				instanceFound: true,
				classicWrapper: Boolean( editable.closest( '.ck-editor' ) ),
				toolbarFound: Boolean( document.querySelector( '.ck-toolbar' ) ),
				licenseKeyIsGpl: instance.config.get( 'licenseKey' ) === 'GPL',
				readOnly: instance.isReadOnly
			};
		} );

		return {
			ok: editor.instanceFound && !editor.readOnly && errors.length === 0,
			...editor,
			errors: errors.slice( 0, 5 ),
			warnings: warnings.slice( 0, 5 )
		};
	} catch ( error ) {
		return { ok: false, error: String( error ).slice( 0, 500 ), errors: errors.slice( 0, 5 ) };
	} finally {
		await browser.close();
		server.close();
	}
}
