/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpProbe } from '../../../evals/scripts/checks/probe.js';

describe( 'evals/scripts/checks/probe', () => {
	const origins = [ 'https://ckeditor.com' ];

	afterEach( () => {
		vi.unstubAllGlobals();
	} );

	function response( status, location ) {
		return { status, headers: new Headers( location ? { location } : {} ), body: null };
	}

	function stubFetch( implementation ) {
		const fetch = vi.fn( implementation );

		vi.stubGlobal( 'fetch', fetch );

		return fetch;
	}

	it( 'should repeat each request once, without the tracking parameters', async () => {
		const fetch = stubFetch( async () => response( 200 ) );
		const probe = createHttpProbe();
		const statuses = await Promise.all( [
			probe( 'https://ckeditor.com/docs/a.md?utm_source=skill&v=1', { follow: true, origins } ),
			probe( 'https://ckeditor.com/docs/a.md?utm_source=other&v=1', { follow: true, origins } )
		] );

		expect( statuses ).to.deep.equal( [ 200, 200 ] );
		expect( fetch.mock.calls.map( ( [ url ] ) => url ) ).to.deep.equal( [ 'https://ckeditor.com/docs/a.md?v=1' ] );
	} );

	it( 'should follow the redirects within the docs origins only when the command follows them', async () => {
		const fetch = stubFetch( async url => url.endsWith( '/moved.md' ) ? response( 301, '/docs/new.md' ) : response( 200 ) );
		const probe = createHttpProbe();

		expect( await probe( 'https://ckeditor.com/docs/moved.md', { follow: true, origins } ) ).to.equal( 200 );
		expect( await probe( 'https://ckeditor.com/docs/moved.md', { follow: false, origins } ) ).to.equal( 301 );
		expect( fetch.mock.calls.map( ( [ url, { redirect } ] ) => [ url, redirect ] ) ).to.deep.equal( [
			[ 'https://ckeditor.com/docs/moved.md', 'manual' ],
			[ 'https://ckeditor.com/docs/new.md', 'manual' ],
			[ 'https://ckeditor.com/docs/moved.md', 'manual' ]
		] );
	} );

	it( 'should not follow a redirect to another origin, and give the redirect status', async () => {
		const fetch = stubFetch( async () => response( 302, 'http://169.254.169.254/latest/' ) );

		expect( await createHttpProbe()( 'https://ckeditor.com/docs/a.md', { follow: true, origins } ) ).to.equal( 302 );
		expect( fetch ).toHaveBeenCalledTimes( 1 );
	} );

	it( 'should not request a URL of another origin', async () => {
		const fetch = stubFetch( async () => response( 200 ) );
		const probe = createHttpProbe();

		for ( const url of [ 'https://other.example/ckeditor.com/docs/a.md', 'https://ckeditor.com@other.example/docs/a.md', 'http://ckeditor.com/docs/a.md' ] ) {
			await expect( probe( url, { follow: true, origins } ) ).rejects.toThrow( 'because its origin is not a docs origin' );
		}

		expect( fetch ).not.toHaveBeenCalled();
	} );

	it( 'should stop after the maximum number of redirects', async () => {
		const fetch = stubFetch( async () => response( 301, '/docs/loop.md' ) );

		expect( await createHttpProbe( { maxRedirects: 2 } )( 'https://ckeditor.com/docs/a.md', { follow: true, origins } ) ).to.equal( 301 );
		expect( fetch ).toHaveBeenCalledTimes( 3 );
	} );

	it( 'should repeat a request that fails with a network error', async () => {
		const fetch = vi.fn()
			.mockRejectedValueOnce( new Error( 'fetch failed' ) )
			.mockResolvedValueOnce( response( 404 ) );

		vi.stubGlobal( 'fetch', fetch );

		expect( await createHttpProbe( { retryDelay: 0 } )( 'https://ckeditor.com/docs/a.md', { follow: true, origins } ) ).to.equal( 404 );
		expect( fetch ).toHaveBeenCalledTimes( 2 );
	} );

	it( 'should reject when each attempt fails', async () => {
		const fetch = stubFetch( async () => {
			throw new Error( 'fetch failed' );
		} );

		await expect( createHttpProbe( { retryDelay: 0 } )( 'https://ckeditor.com/docs/a.md', { follow: true, origins } ) )
			.rejects.toThrow( 'fetch failed' );
		expect( fetch ).toHaveBeenCalledTimes( 3 );
	} );
} );
