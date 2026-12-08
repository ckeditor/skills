/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import upath from 'upath';
import { findSkills } from '../../release/utils/skills.js';
import { findMarkdownFiles } from './docstracking.js';

// A URL runs until whitespace or until a character that ends a URL in markdown or in code, the same way as
// `DOCS_URL_PATTERN` in `docstracking.js`. A punctuation mark at the end belongs to the sentence.
export const URL_PATTERN = /https?:\/\/[^\s<>()[\]|`'"]*[^\s<>()[\]|`'".,:;!?*]/g;

// The hosts of the examples. They do not exist, so the script does not request them.
const EXAMPLE_HOSTNAMES = [ 'localhost', '127.0.0.1', 'example.com', 'example.org', 'example.net' ];

// The top-level domains that are reserved for tests and examples, for example `bundle-check.test`.
const EXAMPLE_TOP_LEVEL_DOMAINS = [ 'test', 'example', 'invalid', 'localhost' ];

/**
 * The links that do not return 200 by design. A link in this list passes only with the response that it expects,
 * so it is still checked: when it is removed, its response changes and the check fails.
 *
 * The keys are normalized, as `normalizeUrl()` returns them.
 *
 * @type {Map.<string, { status: number, location?: string, reason: string }>}
 */
export const EXPECTED_RESPONSES = new Map( [
	[ 'https://ckeditor5.mcp.kapa.ai/', {
		status: 405,
		reason: 'An MCP endpoint. It accepts only POST requests.'
	} ],
	[ 'https://portal.ckeditor.com/', {
		status: 307,
		location: 'https://portal.ckeditor.com/signin',
		reason: 'The Customer Portal sends a visitor who is not signed in to the sign-in page.'
	} ]
] );

// A response with one of these statuses may come from a short outage, so the request is retried.
const RETRY_STATUSES = [ 408, 429, 500, 502, 503, 504 ];

const USER_AGENT = 'ckeditor-skills-link-check (+https://github.com/ckeditor/skills)';

/**
 * Returns every link in the markdown files of the skills, without the duplicates. Each link has the places where
 * the skills use it.
 *
 * @param {object} options
 * @param {string} options.cwd Root of the repository.
 * @returns {Promise.<{ links: Array.<Link>, skippedLinks: Array.<Link> }>} The links to check, sorted by URL, and
 * the templates and examples that the check skips.
 */
export async function collectLinks( { cwd } ) {
	const links = new Map();
	const skippedLinks = new Map();

	for ( const skill of await findSkills( { cwd } ) ) {
		for ( const file of await findMarkdownFiles( { cwd, directory: skill.directory } ) ) {
			const content = await fs.readFile( upath.join( cwd, file ), 'utf-8' );

			for ( const match of content.matchAll( URL_PATTERN ) ) {
				const location = `${ file }:${ content.slice( 0, match.index ).split( '\n' ).length }`;
				const nextCharacter = content[ match.index + match[ 0 ].length ];

				if ( isSkipped( match[ 0 ], nextCharacter ) ) {
					addLocation( skippedLinks, match[ 0 ], location );
				} else {
					addLocation( links, normalizeUrl( match[ 0 ] ), location );
				}
			}
		}
	}

	return {
		links: sortByUrl( links ),
		skippedLinks: sortByUrl( skippedLinks )
	};
}

/**
 * Returns the URL to request: without the tracking parameters, so that the docs access logs do not count the check,
 * and without the fragment, which the server does not get.
 *
 * @param {string} url
 * @returns {string}
 */
export function normalizeUrl( url ) {
	const normalizedUrl = new URL( url );

	for ( const name of [ ...normalizedUrl.searchParams.keys() ] ) {
		if ( name.startsWith( 'utm_' ) ) {
			normalizedUrl.searchParams.delete( name );
		}
	}

	normalizedUrl.hash = '';

	return normalizedUrl.href;
}

/**
 * Tells if the URL is a template or an example, which the check skips. A template has a placeholder, for example
 * `update-to-{N}` or `ckeditor5/<VERSION>/`. Thus, `<` right after the URL starts a placeholder too.
 *
 * @param {string} url
 * @param {string} [nextCharacter] The character in the text right after the URL.
 * @returns {boolean}
 */
export function isSkipped( url, nextCharacter ) {
	if ( url.includes( '{' ) || url.includes( '}' ) || nextCharacter === '<' ) {
		return true;
	}

	const { hostname } = new URL( url );

	return EXAMPLE_HOSTNAMES.includes( hostname ) || EXAMPLE_TOP_LEVEL_DOMAINS.includes( hostname.split( '.' ).pop() );
}

/**
 * Requests the URL and returns the problem, or `null` when the URL returns 200 or the response it expects. A redirect
 * is a problem too, because the skill should link the new page. A request that fails because of a network error or
 * a response that may come from a short outage is retried once.
 *
 * @param {string} url A normalized URL.
 * @param {object} [options]
 * @param {typeof fetch} [options.fetch]
 * @param {number} [options.timeout] The time limit of a request, in milliseconds.
 * @param {number} [options.retryDelay] The time between the first request and the retry, in milliseconds.
 * @returns {Promise.<string|null>}
 */
export async function checkLink( url, { fetch = globalThis.fetch, timeout = 15_000, retryDelay = 3_000 } = {} ) {
	let result = await requestLink( url, { fetch, timeout } );

	if ( result.retry ) {
		await new Promise( resolve => setTimeout( resolve, retryDelay ) );

		result = await requestLink( url, { fetch, timeout } );
	}

	return result.problem;
}

/**
 * Checks the links, a few at a time, so that the check is quick and does not flood a server.
 *
 * @param {Array.<Link>} links
 * @param {object} [options]
 * @param {number} [options.concurrency]
 * @param {typeof fetch} [options.fetch]
 * @param {number} [options.timeout]
 * @param {number} [options.retryDelay]
 * @returns {Promise.<Array.<Link & { problem: string }>>} The links that fail, in the order of `links`.
 */
export async function checkLinks( links, { concurrency = 4, ...options } = {} ) {
	const problems = new Array( links.length ).fill( null );
	let nextIndex = 0;

	async function work() {
		while ( nextIndex < links.length ) {
			const index = nextIndex++;

			problems[ index ] = await checkLink( links[ index ].url, options );
		}
	}

	await Promise.all( Array.from( { length: Math.min( concurrency, links.length ) }, work ) );

	return links
		.map( ( link, index ) => ( { ...link, problem: problems[ index ] } ) )
		.filter( link => link.problem );
}

/**
 * Formats a link that fails, with every place that uses it, for example:
 *
 *		https://ckeditor.com/docs/…/css.html: redirects (301) to https://ckeditor.com/docs/…/content-styles.html
 *		  skills/ckeditor/references/configuration.md:87
 *
 * @param {Link & { problem: string }} link
 * @returns {string}
 */
export function formatProblem( { url, problem, locations } ) {
	return [ `${ url }: ${ problem }`, ...locations.map( location => `  ${ location }` ) ].join( '\n' );
}

/**
 * @param {string} url
 * @param {object} options
 * @param {typeof fetch} options.fetch
 * @param {number} options.timeout
 * @returns {Promise.<{ problem: string|null, retry: boolean }>}
 */
async function requestLink( url, { fetch, timeout } ) {
	let response;

	try {
		response = await fetch( url, {
			redirect: 'manual',
			headers: { 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout( timeout )
		} );
	} catch ( error ) {
		return { problem: `the request failed (${ error.cause?.code || error.message })`, retry: true };
	}

	// Only the status matters, so the body is not downloaded.
	await response.body?.cancel();

	const location = response.headers.get( 'location' );
	const target = location ? new URL( location, url ).href : null;
	const expected = EXPECTED_RESPONSES.get( url ) ?? { status: 200 };

	if ( response.status === expected.status && ( !expected.location || target === expected.location ) ) {
		return { problem: null, retry: false };
	}

	return {
		problem: target ?
			`redirects (${ response.status }) to ${ target }` :
			`returns ${ response.status }` + ( expected.status !== 200 ? `, expected ${ expected.status }` : '' ),
		retry: RETRY_STATUSES.includes( response.status )
	};
}

/**
 * @param {Map.<string, Array.<string>>} links
 * @param {string} url
 * @param {string} location
 */
function addLocation( links, url, location ) {
	if ( !links.has( url ) ) {
		links.set( url, [] );
	}

	links.get( url ).push( location );
}

/**
 * @param {Map.<string, Array.<string>>} links
 * @returns {Array.<Link>}
 */
function sortByUrl( links ) {
	return [ ...links ]
		.map( ( [ url, locations ] ) => ( { url, locations } ) )
		.sort( ( a, b ) => a.url.localeCompare( b.url ) );
}

/**
 * @typedef {object} Link
 * @property {string} url
 * @property {Array.<string>} locations The places that use the link, as `file:line`, relative to the repository root.
 */
