/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { normalizeUrl } from '../../../scripts/skills/utils/links.js';
import { createLimit } from '../lib/limit.js';

const REDIRECT_STATUSES = [ 301, 302, 303, 307, 308 ];

/**
 * Creates the HTTP probe of the docs fetches that the agent made with shell commands. The transcript has no HTTP status
 * of a shell command, so the probe repeats the request from the host after the run, with the same redirect behavior.
 * Without redirects, a moved page gives its redirect status, because the agent then got no page. The probe removes the
 * tracking parameters, so that the access logs of the docs do not count the repeated requests. It repeats each URL
 * only once in a batch. It repeats a request that fails with a network error, because such an error makes the
 * batch incomplete.
 *
 * The probe runs outside the network limits of the task, so it requests only the given docs origins. It follows the
 * redirects itself, and it does not follow a redirect to another origin. Such a redirect gives its redirect status, so
 * the fetch fails. The agent could not get such a page either, because the allowlist of the task blocked the request.
 *
 * @param {object} [options]
 * @param {number} [options.concurrency]
 * @param {number} [options.timeout] For each request, in milliseconds.
 * @param {number} [options.attempts]
 * @param {number} [options.retryDelay] In milliseconds. It grows with each attempt.
 * @param {number} [options.maxRedirects]
 * @returns {function(string, {follow: boolean, origins: Array<string>}): Promise<number>} Gives the HTTP status. It
 * rejects a URL of another origin without a request. When each attempt fails with a network error, the promise
 * rejects, so the check cannot run, and the batch is incomplete.
 */
export function createHttpProbe( { concurrency = 4, timeout = 15_000, attempts = 3, retryDelay = 2_000, maxRedirects = 10 } = {} ) {
	const limit = createLimit( concurrency );
	const statuses = new Map();

	return async ( url, { follow, origins } ) => {
		const requestUrl = normalizeUrl( url );

		if ( !origins.includes( new URL( requestUrl ).origin ) ) {
			throw new Error( `The probe does not request ${ requestUrl }, because its origin is not a docs origin.` );
		}

		const key = [ follow ? 'follow' : 'manual', ...origins, requestUrl ].join( ' ' );

		if ( !statuses.has( key ) ) {
			statuses.set( key, limit( () => withRetries( () => request( requestUrl, { follow, origins } ) ) ) );
		}

		return statuses.get( key );
	};

	async function request( startUrl, { follow, origins } ) {
		let currentUrl = startUrl;

		for ( let redirects = 0; ; redirects++ ) {
			const response = await fetch( currentUrl, { redirect: 'manual', signal: AbortSignal.timeout( timeout ) } );

			await response.body?.cancel();

			const nextUrl = follow && REDIRECT_STATUSES.includes( response.status ) && redirects < maxRedirects ?
				resolveLocation( response.headers.get( 'location' ), currentUrl ) :
				null;

			if ( !nextUrl || !origins.includes( nextUrl.origin ) ) {
				return response.status;
			}

			currentUrl = nextUrl.href;
		}
	}

	async function withRetries( callback ) {
		for ( let attempt = 1; ; attempt++ ) {
			try {
				return await callback();
			} catch ( error ) {
				if ( attempt >= attempts ) {
					throw error;
				}

				await sleep( retryDelay * attempt );
			}
		}
	}
}

function resolveLocation( location, baseUrl ) {
	try {
		return location ? new URL( location, baseUrl ) : null;
	} catch {
		return null;
	}
}
