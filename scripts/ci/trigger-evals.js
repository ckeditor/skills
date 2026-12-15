#!/usr/bin/env node

/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/*

Usage (CircleCI, on `master`):
node scripts/ci/trigger-evals.js --pipeline-definition-id <id>

Starts the eval pipeline when the pushed commit changes the skills. The new pipeline runs the `evals` workflow on the
same commit and records its results in the history. A merge commit compares with its first parent, so the check covers
the whole merged branch. See `evals/README.md`.

It reads `CIRCLE_SHA1`, `CIRCLE_BRANCH`, `CIRCLE_PROJECT_USERNAME`, `CIRCLE_PROJECT_REPONAME`, and `CKE5_CIRCLE_TOKEN`.

*/

import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { SKILLS_DIRECTORY } from '../constants.js';

const { values: options } = parseArgs( {
	options: {
		'pipeline-definition-id': { type: 'string' }
	}
} );

try {
	const changedFiles = execFileSync( 'git', [ 'diff', '--name-only', 'HEAD^1', 'HEAD', '--', SKILLS_DIRECTORY ], { encoding: 'utf8' } )
		.split( '\n' )
		.filter( Boolean );

	if ( !changedFiles.length ) {
		console.log( 'The commit does not change the skills, so the evals do not run.' );
	} else {
		console.log( `The commit changes ${ changedFiles.length } files of the skills. Starting the evals...` );

		await triggerEvals( {
			slug: `${ process.env.CIRCLE_PROJECT_USERNAME }/${ process.env.CIRCLE_PROJECT_REPONAME }`,
			branch: process.env.CIRCLE_BRANCH,
			commit: process.env.CIRCLE_SHA1,
			definitionId: options[ 'pipeline-definition-id' ],
			token: process.env.CKE5_CIRCLE_TOKEN
		} );

		console.log( 'The eval pipeline started.' );
	}
} catch ( error ) {
	process.exitCode = 1;

	console.error( error );
}

async function triggerEvals( { slug, branch, commit, definitionId, token } ) {
	if ( !definitionId || !token ) {
		throw new Error( 'The script needs `--pipeline-definition-id` and the `CKE5_CIRCLE_TOKEN` variable.' );
	}

	const response = await fetch( `https://circleci.com/api/v2/project/gh/${ slug }/pipeline/run`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'Accept': 'application/json',
			'Circle-Token': token
		},
		body: JSON.stringify( {
			definition_id: definitionId,
			config: { branch },
			checkout: { branch },
			parameters: { isEval: true, evalRecord: true, triggerCommitHash: commit }
		} )
	} );
	const body = await response.json().catch( () => ( {} ) );

	if ( !response.ok || body.error_message || body.message ) {
		throw new Error( `CircleCI did not start the eval pipeline (HTTP ${ response.status }): ${ body.error_message ?? body.message ?? '' }` );
	}
}
