/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { normalizeUrl } from '../../../scripts/skills/utils/links.js';
import { createLimit } from '../lib/limit.js';

/**
 * Creates the HTTP probe of the docs fetches that the agent made with shell commands. The transcript has no HTTP status
 * of a shell command, so the probe repeats the request from the host after the run, with the same redirect behavior.
 * Without redirects, a moved page gives its redirect status, because the agent then got no page. The probe removes the
 * tracking parameters, so that the access logs of the docs do not count the repeated requests. It repeats each URL
 * only once in a batch. It repeats a request that fails with a network error, because such an error makes the
 * batch incomplete.
 *
 * @param {object} [options]
 * @param {number} [options.concurrency]
 * @param {number} [options.timeout] For each attempt, in milliseconds.
 * @param {number} [options.attempts]
 * @param {number} [options.retryDelay] In milliseconds. It grows with each attempt.
 * @returns {function(string, {follow: boolean}): Promise<number>} Gives the HTTP status. When each attempt fails with
 * a network error, the promise rejects, so the check cannot run, and the batch is incomplete.
 */
export function createHttpProbe( { concurrency = 4, timeout = 15_000, attempts = 3, retryDelay = 2_000 } = {} ) {
	const limit = createLimit( concurrency );
	const statuses = new Map();

	return ( url, { follow } ) => {
		const requestUrl = normalizeUrl( url );
		const key = `${ follow ? 'follow' : 'manual' } ${ requestUrl }`;

		if ( !statuses.has( key ) ) {
			statuses.set( key, limit( async () => {
				for ( let attempt = 1; ; attempt++ ) {
					try {
						const response = await fetch( requestUrl, { redirect: follow ? 'follow' : 'manual', signal: AbortSignal.timeout( timeout ) } );

						await response.body?.cancel();

						return response.status;
					} catch ( error ) {
						if ( attempt >= attempts ) {
							throw error;
						}

						await sleep( retryDelay * attempt );
					}
				}
			} ) );
		}

		return statuses.get( key );
	};
}
