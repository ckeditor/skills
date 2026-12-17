/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import upath from 'upath';
import { checksFor } from '../lib/suite.js';
import {
	countAgentSteps,
	findShellCommands,
	findShellFetches,
	findSkillCalls,
	findWebFetches,
	readFinalMessage,
	readToolCalls
} from './trajectory.js';

/**
 * Computes the checks of one run. The outcome of a pass/fail check is `{ passed, total }`: one run for most checks,
 * or one event for each docs fetch. The outcome of a metric is `{ value }`. A check that could not run gets
 * `{ error }`, which makes the batch incomplete. A judge check without a judge gets `{ skipped }`.
 *
 * @param {object} options
 * @param {object} options.suite
 * @param {object} options.agentTrajectory The `trajectory` config of the agent in `suite.yaml`.
 * @param {object} options.trial A run from `readTrials()`.
 * @param {function|null} options.judge Gets `{ check, input }` and returns `{ passed, votes }`. `null` skips the judge.
 * @param {function|null} [options.probe] Gives the HTTP status of a URL, for the docs fetches of shell commands. See
 * `createHttpProbe()`.
 * @returns {Promise<object>} The outcomes by check ID.
 */
export async function evaluateChecks( { suite, agentTrajectory, trial, judge, probe = null } ) {
	const outcomes = {};
	const calls = trial.trajectory ? readToolCalls( trial.trajectory ) : null;

	for ( const check of checksFor( suite, trial.task, trial.arm ) ) {
		try {
			outcomes[ check.id ] = await evaluateCheck( { check, agentTrajectory, trial, calls, judge, probe } );
		} catch ( error ) {
			outcomes[ check.id ] = { error: error.message };
		}
	}

	return outcomes;
}

async function evaluateCheck( { check, agentTrajectory, trial, calls, judge, probe } ) {
	switch ( check.kind ) {
		case 'skill-call': {
			const called = findSkillCalls( requireCalls( calls ), agentTrajectory, check.skill ).length > 0;

			return passFail( check.expect === 'called' ? called : !called );
		}

		case 'shell-command': {
			const pattern = new RegExp( check.pattern );
			const outputPattern = check.outputPattern ? new RegExp( check.outputPattern ) : null;
			const matching = findShellCommands( requireCalls( calls ), agentTrajectory )
				.filter( ( { command } ) => pattern.test( command ) )
				.filter( ( { output } ) => !outputPattern || outputPattern.test( output ) );

			return passFail( matching.length > 0 );
		}

		case 'file-pattern': {
			const text = await readWorkspaceFile( trial, check.file );
			const matched = text !== null && new RegExp( check.pattern ).test( text );

			return passFail( check.expect === 'match' ? matched : text !== null && !matched );
		}

		case 'verifier-reward': {
			const reward = trial.rewards?.[ check.reward ];

			if ( reward === undefined ) {
				throw new Error( `The verifier gave no "${ check.reward }" reward.` );
			}

			return passFail( reward >= 1 );
		}

		case 'docs-fetches': {
			const fetches = findWebFetches( requireCalls( calls ), agentTrajectory )
				.filter( ( { url } ) => isDocsUrl( check, url ) )
				.map( fetch => ( { ...fetch, tool: 'web-fetch' } ) );

			for ( const { url, follow } of findShellFetches( calls, agentTrajectory ).filter( ( { url } ) => isDocsUrl( check, url ) ) ) {
				if ( !probe ) {
					throw new Error( 'The run fetched docs with shell commands, but the check has no HTTP probe.' );
				}

				const status = await probe( url, { follow, origins: check.origins } );

				// Without redirects, a redirect status means that the agent got no page.
				fetches.push( { url, status, ok: status >= 200 && status < 300, tool: 'shell' } );
			}

			return { passed: fetches.filter( fetch => fetch.ok ).length, total: fetches.length, events: fetches };
		}

		case 'metric':
			return { value: readMetric( check.metric, trial ) };

		case 'judge': {
			if ( !judge ) {
				return { skipped: 'The judge did not run.' };
			}

			const input = await readJudgeInput( check.input, trial );

			if ( input === null ) {
				return { ...passFail( false ), note: `The input "${ check.input }" does not exist.` };
			}

			const { passed, votes } = await judge( { check, input } );

			return { ...passFail( passed ), votes };
		}
	}

	throw new Error( `Unknown check kind: ${ check.kind }.` );
}

function passFail( passed ) {
	return { passed: passed ? 1 : 0, total: 1 };
}

function requireCalls( calls ) {
	if ( !calls ) {
		throw new Error( 'The run has no trajectory.' );
	}

	return calls;
}

async function readWorkspaceFile( trial, file ) {
	if ( !trial.workspace ) {
		throw new Error( 'The run has no collected project.' );
	}

	try {
		return await fs.readFile( upath.join( trial.workspace, file ), 'utf8' );
	} catch {
		return null;
	}
}

async function readJudgeInput( input, trial ) {
	if ( input === 'final-message' ) {
		if ( !trial.trajectory ) {
			throw new Error( 'The run has no trajectory.' );
		}

		return readFinalMessage( trial.trajectory );
	}

	if ( input.startsWith( 'file:' ) ) {
		return readWorkspaceFile( trial, input.slice( 'file:'.length ) );
	}

	throw new Error( `Unknown judge input: ${ input }.` );
}

function readMetric( metric, trial ) {
	const usage = trial.result?.agent_result;
	const timing = trial.result?.agent_execution;

	switch ( metric ) {
		case 'output-tokens':
			return requireNumber( usage?.n_output_tokens, 'The run has no token counts.' );

		case 'total-tokens':
			// Harbor counts the cache reads and writes in `n_input_tokens`.
			return requireNumber( usage?.n_input_tokens, 'The run has no token counts.' ) + ( usage.n_output_tokens ?? 0 );

		case 'turns':
			if ( !trial.trajectory ) {
				throw new Error( 'The run has no trajectory.' );
			}

			return countAgentSteps( trial.trajectory );

		case 'minutes': {
			const minutes = ( Date.parse( timing?.finished_at ) - Date.parse( timing?.started_at ) ) / 60_000;

			return requireNumber( Number.isFinite( minutes ) ? minutes : undefined, 'The run has no agent times.' );
		}
	}

	throw new Error( `Unknown metric: ${ metric }.` );
}

function requireNumber( value, message ) {
	if ( typeof value !== 'number' ) {
		throw new Error( message );
	}

	return value;
}

// The origin must be equal, because a pattern on the whole URL also matches a docs URL in the path or in the user name
// of another host.
function isDocsUrl( check, url ) {
	let parsed;

	try {
		parsed = new URL( url );
	} catch {
		return false;
	}

	return check.origins.includes( parsed.origin ) && new RegExp( check.pathPattern ).test( parsed.pathname );
}
