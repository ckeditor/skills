#!/usr/bin/env node

/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/*

Usage:
pnpm evals:selftest [--network open] [--out <dir>]
pnpm evals:selftest --judge [--env-file <file>]

Makes sure that the checks fail for broken input. The checks that read only the trajectory or the files have their
self-tests in `tests/evals/`.

Without `--judge`, it runs the verifier of each task with broken projects. For each variant in
`evals/selftest/verifier/<task>/`, the `oracle` agent of Harbor runs the variant script instead of an agent. The
`reference` variant runs the solution of the task (`tasks/<task>/solution/solve.sh`). The other variants can run it as
`/solution/reference.sh` and then break something. `expected.json` gives the rewards that each variant must get. No API
key is necessary.

With `--judge`, it gives the LLM judge of each judge check good and broken inputs from `evals/selftest/judges/`.
`expected.json` gives the verdict for each input. The judge needs an API key (see `evals/README.md`).

*/

import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import upath from 'upath';
import { createJudge, JUDGE_API_KEY_VARIABLES } from './checks/judge.js';
import { loadEnvFile } from './lib/env.js';
import { buildImages, copyTasks, makeJobConfig, readTaskStarters, runHarborJob } from './lib/harbor.js';
import { EVALS_DIRECTORY, loadSuite } from './lib/suite.js';

const SELFTEST_DIRECTORY = upath.join( EVALS_DIRECTORY, 'selftest' );

const { values: options } = parseArgs( {
	options: {
		'judge': { type: 'boolean', default: false },
		'network': { type: 'string', default: 'allowlist' },
		'env-file': { type: 'string' },
		'out': { type: 'string' }
	}
} );

try {
	if ( options[ 'env-file' ] ) {
		await loadEnvFile( options[ 'env-file' ] );
	}

	const failures = options.judge ? await testJudge() : await testVerifiers();

	console.log( failures ? `\n[selftest] ${ failures } results are not as expected.` : '\n[selftest] All results are as expected.' );
	process.exitCode = failures ? 1 : 0;
} catch ( error ) {
	console.error( error );
	process.exitCode = 2;
}

async function testVerifiers() {
	const verifierDir = upath.join( SELFTEST_DIRECTORY, 'verifier' );
	const outDir = upath.resolve( options.out ?? upath.join( EVALS_DIRECTORY, '.out', `selftest-${ Date.now() }` ) );
	const tasks = ( await fs.readdir( verifierDir, { withFileTypes: true } ) ).filter( entry => entry.isDirectory() ).map( entry => entry.name );
	const variants = [];

	for ( const task of tasks ) {
		const expected = JSON.parse( await fs.readFile( upath.join( verifierDir, task, 'expected.json' ), 'utf8' ) );

		for ( const [ variant, rewards ] of Object.entries( expected ) ) {
			variants.push( { task, variant, rewards, name: `${ task }--${ variant }` } );
		}
	}

	console.log( `[selftest] ${ variants.length } variants of ${ tasks.length } tasks. Output: ${ outDir }` );
	buildImages( ( await readTaskStarters( tasks ) ).values() );

	for ( const { task, variant, name } of variants ) {
		const target = upath.join( outDir, 'tasks' );

		await copyTasks( { tasks: [ task ], target, network: options.network } );
		await fs.rename( upath.join( target, task ), upath.join( target, name ) );

		if ( variant !== 'reference' ) {
			const solutionDir = upath.join( target, name, 'solution' );

			await fs.rename( upath.join( solutionDir, 'solve.sh' ), upath.join( solutionDir, 'reference.sh' ) );
			await fs.copyFile( upath.join( verifierDir, task, `${ variant }.sh` ), upath.join( solutionDir, 'solve.sh' ) );
		}
	}

	const config = makeJobConfig( {
		name: 'selftest',
		jobsDir: upath.join( outDir, 'jobs' ),
		taskDirs: variants.map( ( { name } ) => upath.join( outDir, 'tasks', name ) ),
		agent: { harbor: { name: 'oracle', model: null, kwargs: {} } },
		agentKwargs: {},
		arms: [ { arm: 'skill', skillsDir: null } ],
		runs: 1,
		concurrency: 4,
		verify: true
	} );
	const configPath = upath.join( outDir, 'jobs', 'selftest.json' );

	await fs.mkdir( upath.dirname( configPath ), { recursive: true } );
	await fs.writeFile( configPath, JSON.stringify( config, null, '\t' ) + '\n' );
	await runHarborJob( { configPath, envFile: null, logPath: upath.join( outDir, 'jobs', 'selftest.log' ) } );

	const results = await readRewards( upath.join( outDir, 'jobs', 'selftest' ) );
	let failures = 0;

	console.log( '\n| Variant | Expected | Got | Result |\n|---|---|---|---|' );

	for ( const { name, rewards } of variants ) {
		const got = results.get( name ) ?? null;
		const ok = got !== null && Object.entries( rewards ).every( ( [ key, value ] ) => got[ key ] === value );

		failures += ok ? 0 : 1;
		console.log( `| ${ name } | ${ JSON.stringify( rewards ) } | ${ JSON.stringify( got ) } | ${ ok ? 'as expected' : '**not as expected**' } |` );
	}

	return failures;
}

async function testJudge() {
	const suite = await loadSuite();
	const judgesDir = upath.join( SELFTEST_DIRECTORY, 'judges' );
	const expected = JSON.parse( await fs.readFile( upath.join( judgesDir, 'expected.json' ), 'utf8' ) );
	const apiKey = JUDGE_API_KEY_VARIABLES.map( name => process.env[ name ] ).find( Boolean );

	if ( !apiKey ) {
		throw new Error( `The judge needs an API key in ${ JUDGE_API_KEY_VARIABLES.join( ' or ' ) }.` );
	}

	const { judge, usage } = createJudge( { settings: suite.judge, apiKey } );
	const cases = Object.entries( expected ).flatMap( ( [ checkId, inputs ] ) => Object.entries( inputs ).map( ( [ file, passed ] ) => {
		if ( suite.checks[ checkId ]?.kind !== 'judge' ) {
			throw new Error( `The suite has no judge check "${ checkId }".` );
		}

		return { check: { id: checkId, ...suite.checks[ checkId ] }, file, passed };
	} ) );

	console.log( `[selftest] ${ cases.length } inputs for the judge \`${ suite.judge.model }\`, ${ suite.judge.votes } votes each.` );

	const results = await Promise.all( cases.map( async ( { check, file, passed } ) => {
		const input = await fs.readFile( upath.join( judgesDir, check.id, file ), 'utf8' );
		const verdict = await judge( { check, input } );

		return { check, file, passed, verdict };
	} ) );
	let failures = 0;

	console.log( '\n| Check | Input | Expected | Votes | Result |\n|---|---|---|---|---|' );

	for ( const { check, file, passed, verdict } of results ) {
		const ok = verdict.passed === passed;
		const votes = verdict.votes.map( vote => vote.passed ? 'PASS' : 'FAIL' ).join( ', ' );

		failures += ok ? 0 : 1;
		console.log( `| ${ check.id } | ${ file } | ${ passed ? 'PASS' : 'FAIL' } | ${ votes } | ${ ok ? 'as expected' : '**not as expected**' } |` );

		if ( !ok ) {
			console.log( verdict.votes.map( vote => `  - ${ vote.reason }` ).join( '\n' ) );
		}
	}

	console.log( `\n[selftest] The judge used ${ usage.requests } requests, ${ usage.inputTokens } input tokens, and ${ usage.outputTokens } output tokens.` );

	return failures;
}

async function readRewards( jobDir ) {
	const rewards = new Map();

	for ( const entry of await fs.readdir( jobDir, { withFileTypes: true } ) ) {
		if ( !entry.isDirectory() ) {
			continue;
		}

		try {
			const result = JSON.parse( await fs.readFile( upath.join( jobDir, entry.name, 'result.json' ), 'utf8' ) );

			rewards.set( result.task_name, result.verifier_result?.rewards ?? null );
		} catch {
			// A trial without a result has no rewards.
		}
	}

	return rewards;
}
