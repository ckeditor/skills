/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpProbe } from '../../../evals/scripts/checks/probe.js';

describe( 'evals/scripts/checks/probe', () => {
	afterEach( () => {
		vi.unstubAllGlobals();
	} );

	it( 'should repeat each request once, with the redirect behavior of the command and without the tracking parameters', async () => {
		const fetch = vi.fn( async ( url, { redirect } ) => ( { status: redirect === 'follow' ? 200 : 301, body: null } ) );

		vi.stubGlobal( 'fetch', fetch );

		const probe = createHttpProbe();
		const statuses = await Promise.all( [
			probe( 'https://ckeditor.com/docs/a.md?utm_source=skill&v=1', { follow: true } ),
			probe( 'https://ckeditor.com/docs/a.md?utm_source=other&v=1', { follow: true } ),
			probe( 'https://ckeditor.com/docs/a.md', { follow: false } )
		] );

		expect( statuses ).to.deep.equal( [ 200, 200, 301 ] );
		expect( fetch.mock.calls.map( ( [ url, { redirect } ] ) => [ url, redirect ] ) ).to.deep.equal( [
			[ 'https://ckeditor.com/docs/a.md?v=1', 'follow' ],
			[ 'https://ckeditor.com/docs/a.md', 'manual' ]
		] );
	} );

	it( 'should repeat a request that fails with a network error', async () => {
		const fetch = vi.fn()
			.mockRejectedValueOnce( new Error( 'fetch failed' ) )
			.mockResolvedValueOnce( { status: 404, body: null } );

		vi.stubGlobal( 'fetch', fetch );

		expect( await createHttpProbe( { retryDelay: 0 } )( 'https://ckeditor.com/docs/a.md', { follow: true } ) ).to.equal( 404 );
		expect( fetch ).toHaveBeenCalledTimes( 2 );
	} );

	it( 'should reject when each attempt fails', async () => {
		const fetch = vi.fn( async () => {
			throw new Error( 'fetch failed' );
		} );

		vi.stubGlobal( 'fetch', fetch );

		await expect( createHttpProbe( { retryDelay: 0 } )( 'https://ckeditor.com/docs/a.md', { follow: true } ) ).rejects.toThrow( 'fetch failed' );
		expect( fetch ).toHaveBeenCalledTimes( 3 );
	} );
} );
