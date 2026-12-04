#!/usr/bin/env node

/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/*

Usage:
pnpm skills:check-links

Requests every link in the markdown files of the skills and fails when a link does not return 200. A redirect fails
too, because the skill should link the new page. A failed request is retried once, so that a short outage does not
fail the check. CI runs the script on each pull request and every night, because a link can break without any change
in this repository. See https://github.com/ckeditor/skills/issues/63.

The script skips templates and examples, for example `update-to-{N}`, `ckeditor5/<VERSION>/` and
`http://localhost:5173`. It removes the tracking parameters, so that the docs access logs do not count the check.

A link that does not return 200 by design, for example an MCP endpoint, goes to `EXPECTED_RESPONSES` in
`scripts/skills/utils/links.js`, with the response that it returns and the reason.

*/

import { ROOT_DIRECTORY } from '../constants.js';
import { checkLinks, collectLinks, formatProblem } from './utils/links.js';

try {
	const { links, skippedLinks } = await collectLinks( { cwd: ROOT_DIRECTORY } );

	console.log( `Checking ${ links.length } links. Skipped ${ skippedLinks.length } templates and examples:` );
	console.log( skippedLinks.map( ( { url } ) => `  ${ url }` ).join( '\n' ) );

	const brokenLinks = await checkLinks( links );

	if ( brokenLinks.length ) {
		process.exitCode = 1;

		console.error( `\n${ brokenLinks.length } of ${ links.length } links are broken:\n` );
		console.error( brokenLinks.map( formatProblem ).join( '\n\n' ) );
	} else {
		console.log( '\nAll links work.' );
	}
} catch ( error ) {
	process.exitCode = 1;

	console.error( error );
}
