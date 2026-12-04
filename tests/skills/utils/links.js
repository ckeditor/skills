/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	EXPECTED_RESPONSES,
	URL_PATTERN,
	checkLink,
	checkLinks,
	collectLinks,
	formatProblem,
	isSkipped,
	normalizeUrl
} from '../../../scripts/skills/utils/links.js';

describe( 'scripts/skills/utils/links', () => {
	describe( 'URL_PATTERN', () => {
		for ( const [ context, text ] of [
			[ 'an autolink', '<https://github.com/a>' ],
			[ 'an inline link', '[A](https://github.com/a)' ],
			[ 'a code span', '`https://github.com/a`' ],
			[ 'a string', '"url": "https://github.com/a"' ],
			[ 'the end of a sentence', 'See https://github.com/a.' ],
			[ 'bold text', '**https://github.com/a**' ]
		] ) {
			it( `should find a URL in ${ context }`, () => {
				expect( text.match( URL_PATTERN ) ).to.deep.equal( [ 'https://github.com/a' ] );
			} );
		}
	} );

	describe( 'normalizeUrl()', () => {
		it( 'should remove the tracking parameters and the fragment', () => {
			expect( normalizeUrl( 'https://ckeditor.com/docs/a.html?utm_source=x&utm_medium=y&utm_content=z#section' ) )
				.to.equal( 'https://ckeditor.com/docs/a.html' );
		} );

		it( 'should keep the other query parameters', () => {
			expect( normalizeUrl( 'https://ckeditor.com/docs/a.html?a=1&utm_source=x&b=2' ) )
				.to.equal( 'https://ckeditor.com/docs/a.html?a=1&b=2' );
		} );

		it( 'should add the slash to a URL without a path, so that both spellings are the same link', () => {
			expect( normalizeUrl( 'https://ckeditor5.mcp.kapa.ai' ) ).to.equal( 'https://ckeditor5.mcp.kapa.ai/' );
		} );
	} );

	describe( 'isSkipped()', () => {
		for ( const url of [
			'https://ckeditor.com/docs/ckeditor5/latest/updating/guides/update-to-{N}.html',
			'https://api.github.com/repos/ckeditor/ckeditor5/releases/tags/v{VERSION}',
			'http://localhost:5173/',
			'http://127.0.0.1:8080',
			'https://bundle-check.test',
			'https://example.com/editor'
		] ) {
			it( `should skip ${ url }`, () => {
				expect( isSkipped( url ) ).to.be.true;
			} );
		}

		it( 'should skip a URL that a placeholder in angle brackets follows', () => {
			expect( isSkipped( 'https://cdn.ckeditor.com/ckeditor5/', '<' ) ).to.be.true;
		} );

		it( 'should not skip a real URL', () => {
			expect( isSkipped( 'https://ckeditor.com/docs/a.html', ')' ) ).to.be.false;
			expect( isSkipped( 'https://ckeditor.com/docs/a.html' ) ).to.be.false;
		} );
	} );

	describe( 'collectLinks()', () => {
		let cwd;

		beforeEach( async () => {
			cwd = await fs.mkdtemp( upath.join( os.tmpdir(), 'ckeditor-skills-' ) );
		} );

		afterEach( async () => {
			await fs.rm( cwd, { recursive: true, force: true } );
		} );

		it( 'should return the links of every skill, without the duplicates, with every place that uses them', async () => {
			await createSkill( 'ckeditor', [
				'See <https://ckeditor.com/docs/a.html?utm_source=ckeditor-skill&utm_content=ckeditor>.',
				'And [the section](https://ckeditor.com/docs/a.html?utm_source=ckeditor-skill#section).'
			] );
			await createSkill( 'ckeditor-update', [ 'See https://github.com/ckeditor/ckeditor5.' ] );
			await writeFile( 'skills/ckeditor-update/references/nested/guide.md', 'Also https://ckeditor.com/docs/a.html.\n' );

			const { links } = await collectLinks( { cwd } );

			expect( links ).to.deep.equal( [
				{
					url: 'https://ckeditor.com/docs/a.html',
					locations: [
						'skills/ckeditor/SKILL.md:6',
						'skills/ckeditor/SKILL.md:7',
						'skills/ckeditor-update/references/nested/guide.md:1'
					]
				},
				{
					url: 'https://github.com/ckeditor/ckeditor5',
					locations: [ 'skills/ckeditor-update/SKILL.md:6' ]
				}
			] );
		} );

		it( 'should return the templates and examples separately', async () => {
			await createSkill( 'ckeditor', [
				'Read `https://ckeditor.com/docs/update-to-{N}.html`.',
				'Load `https://cdn.ckeditor.com/ckeditor5/<VERSION>/ckeditor5.css`.',
				'Open `http://localhost:5173/`.'
			] );

			const { links, skippedLinks } = await collectLinks( { cwd } );

			expect( links ).to.deep.equal( [] );
			expect( skippedLinks.map( ( { url } ) => url ) ).to.deep.equal( [
				'http://localhost:5173/',
				'https://cdn.ckeditor.com/ckeditor5/',
				'https://ckeditor.com/docs/update-to-{N}.html'
			] );
		} );

		it( 'should check only the markdown files', async () => {
			await createSkill( 'ckeditor', [] );
			await writeFile( 'skills/ckeditor/scripts/check.mjs', 'fetch( \'https://github.com/a\' );\n' );

			const { links } = await collectLinks( { cwd } );

			expect( links ).to.deep.equal( [] );
		} );

		async function createSkill( name, lines ) {
			await writeFile( `skills/${ name }/SKILL.md`, [
				'---',
				`name: ${ name }`,
				'description: A skill.',
				'---',
				'',
				...lines,
				''
			].join( '\n' ) );
		}

		async function writeFile( file, content ) {
			await fs.mkdir( upath.dirname( upath.join( cwd, file ) ), { recursive: true } );
			await fs.writeFile( upath.join( cwd, file ), content );
		}
	} );

	describe( 'checkLink()', () => {
		const URL = 'https://ckeditor.com/docs/a.html';

		function check( url, ...responses ) {
			const fetch = vi.fn();

			for ( const response of responses ) {
				if ( response instanceof Error ) {
					fetch.mockRejectedValueOnce( response );
				} else {
					fetch.mockResolvedValueOnce( response );
				}
			}

			return {
				fetch,
				result: checkLink( url, { fetch, retryDelay: 0 } )
			};
		}

		it( 'should pass a link that returns 200', async () => {
			const { fetch, result } = check( URL, createResponse( 200 ) );

			expect( await result ).to.equal( null );
			expect( fetch ).toHaveBeenCalledOnce();
		} );

		it( 'should not follow a redirect and send the user agent of the check', async () => {
			const { fetch, result } = check( URL, createResponse( 200 ) );

			await result;

			expect( fetch ).toHaveBeenCalledWith( URL, expect.objectContaining( {
				redirect: 'manual',
				headers: { 'user-agent': expect.stringContaining( 'github.com/ckeditor/skills' ) }
			} ) );
		} );

		it( 'should fail a link that redirects and name the new location', async () => {
			const { fetch, result } = check( URL, createResponse( 301, { location: '/docs/b.html' } ) );

			expect( await result ).to.equal( 'redirects (301) to https://ckeditor.com/docs/b.html' );
			expect( fetch ).toHaveBeenCalledOnce();
		} );

		it( 'should fail a link that returns 404 without a retry', async () => {
			const { fetch, result } = check( URL, createResponse( 404 ) );

			expect( await result ).to.equal( 'returns 404' );
			expect( fetch ).toHaveBeenCalledOnce();
		} );

		it( 'should retry once after a network error', async () => {
			const { fetch, result } = check( URL, new TypeError( 'fetch failed', { cause: { code: 'ECONNRESET' } } ), createResponse( 200 ) );

			expect( await result ).to.equal( null );
			expect( fetch ).toHaveBeenCalledTimes( 2 );
		} );

		for ( const status of [ 429, 500, 503 ] ) {
			it( `should retry once after a response with status ${ status }`, async () => {
				const { fetch, result } = check( URL, createResponse( status ), createResponse( 200 ) );

				expect( await result ).to.equal( null );
				expect( fetch ).toHaveBeenCalledTimes( 2 );
			} );
		}

		it( 'should fail a link that fails again after the retry', async () => {
			const { fetch, result } = check( URL, createResponse( 503 ), new TypeError( 'fetch failed', { cause: { code: 'ETIMEDOUT' } } ) );

			expect( await result ).to.equal( 'the request failed (ETIMEDOUT)' );
			expect( fetch ).toHaveBeenCalledTimes( 2 );
		} );

		it( 'should wait before the retry', async () => {
			vi.useFakeTimers();

			try {
				const fetch = vi.fn()
					.mockResolvedValueOnce( createResponse( 503 ) )
					.mockResolvedValueOnce( createResponse( 200 ) );
				const result = checkLink( URL, { fetch, retryDelay: 1000 } );

				await vi.advanceTimersByTimeAsync( 999 );
				expect( fetch ).toHaveBeenCalledOnce();

				await vi.advanceTimersByTimeAsync( 1 );
				expect( await result ).to.equal( null );
				expect( fetch ).toHaveBeenCalledTimes( 2 );
			} finally {
				vi.useRealTimers();
			}
		} );

		it( 'should not download the body', async () => {
			const response = createResponse( 200 );

			await check( URL, response ).result;

			expect( response.body.cancel ).toHaveBeenCalledOnce();
		} );

		describe( 'expected responses', () => {
			it( 'should have a reason for every link that does not return 200', () => {
				for ( const [ url, { reason } ] of EXPECTED_RESPONSES ) {
					expect( url ).to.equal( normalizeUrl( url ) );
					expect( reason ).to.be.a( 'string' ).and.not.be.empty;
				}
			} );

			it( 'should pass a link that returns the status that it expects', async () => {
				const { result } = check( 'https://ckeditor5.mcp.kapa.ai/', createResponse( 405 ) );

				expect( await result ).to.equal( null );
			} );

			it( 'should fail a link that returns a different status than it expects', async () => {
				const { result } = check( 'https://ckeditor5.mcp.kapa.ai/', createResponse( 404 ) );

				expect( await result ).to.equal( 'returns 404, expected 405' );
			} );

			it( 'should pass a link that redirects to the location that it expects', async () => {
				const { result } = check( 'https://portal.ckeditor.com/', createResponse( 307, { location: '/signin' } ) );

				expect( await result ).to.equal( null );
			} );

			it( 'should fail a link that redirects to a different location than it expects', async () => {
				const { result } = check( 'https://portal.ckeditor.com/', createResponse( 307, { location: '/gone' } ) );

				expect( await result ).to.equal( 'redirects (307) to https://portal.ckeditor.com/gone' );
			} );
		} );
	} );

	describe( 'checkLinks()', () => {
		it( 'should return the links that fail, in their order, with the problem', async () => {
			const statuses = { 'https://a.com/': 404, 'https://b.com/': 200, 'https://c.com/': 410 };
			const fetch = vi.fn( async url => createResponse( statuses[ url ] ) );

			const brokenLinks = await checkLinks( [
				{ url: 'https://a.com/', locations: [ 'a.md:1' ] },
				{ url: 'https://b.com/', locations: [ 'b.md:1' ] },
				{ url: 'https://c.com/', locations: [ 'c.md:1' ] }
			], { fetch } );

			expect( brokenLinks ).to.deep.equal( [
				{ url: 'https://a.com/', locations: [ 'a.md:1' ], problem: 'returns 404' },
				{ url: 'https://c.com/', locations: [ 'c.md:1' ], problem: 'returns 410' }
			] );
		} );

		it( 'should send at most the given number of requests at a time', async () => {
			let running = 0;
			let maxRunning = 0;

			const fetch = vi.fn( async () => {
				maxRunning = Math.max( maxRunning, ++running );
				await new Promise( resolve => setTimeout( resolve, 5 ) );
				running--;

				return createResponse( 200 );
			} );

			const links = Array.from( { length: 10 }, ( _, index ) => ( { url: `https://${ index }.com/`, locations: [] } ) );

			expect( await checkLinks( links, { fetch, concurrency: 3 } ) ).to.deep.equal( [] );
			expect( fetch ).toHaveBeenCalledTimes( 10 );
			expect( maxRunning ).to.equal( 3 );
		} );

		it( 'should return nothing for no links', async () => {
			expect( await checkLinks( [], { fetch: vi.fn() } ) ).to.deep.equal( [] );
		} );
	} );

	describe( 'formatProblem()', () => {
		it( 'should name the link, the problem, and every place that uses the link', () => {
			expect( formatProblem( {
				url: 'https://ckeditor.com/docs/a.html',
				problem: 'returns 404',
				locations: [ 'skills/ckeditor/SKILL.md:6', 'skills/ckeditor/references/guide.md:12' ]
			} ) ).to.equal( [
				'https://ckeditor.com/docs/a.html: returns 404',
				'  skills/ckeditor/SKILL.md:6',
				'  skills/ckeditor/references/guide.md:12'
			].join( '\n' ) );
		} );
	} );
} );

function createResponse( status, headers = {} ) {
	return {
		status,
		headers: new Headers( headers ),
		body: { cancel: vi.fn( async () => {} ) }
	};
}
