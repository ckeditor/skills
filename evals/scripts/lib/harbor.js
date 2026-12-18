/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import upath from 'upath';
import { EVALS_DIRECTORY } from './suite.js';

export const VERIFIER_IMAGE = 'ckeditor-skills-evals-verifier';

/**
 * @returns {string} The version of the `harbor` command.
 */
export function getHarborVersion() {
	return run( 'harbor', [ '--version' ] ).trim().split( /\s+/ ).pop();
}

/**
 * Returns the starter of each task, from `[metadata].starter` in its `task.toml`.
 *
 * @param {Array<string>} tasks
 * @returns {Promise<Map<string, string>>}
 */
export async function readTaskStarters( tasks ) {
	const starters = new Map();

	for ( const task of tasks ) {
		const config = await fs.readFile( upath.join( EVALS_DIRECTORY, 'tasks', task, 'task.toml' ), 'utf8' );
		const starter = /^starter\s*=\s*"([^"]+)"/m.exec( config )?.[ 1 ];

		if ( !starter ) {
			throw new Error( `The task "${ task }" has no \`starter\` in the \`[metadata]\` section of its task.toml.` );
		}

		starters.set( task, starter );
	}

	return starters;
}

/**
 * Builds the image of the agent for each starter, and the image of the verifier. The tasks use these images by name.
 *
 * @param {Iterable<string>} starters
 * @returns {Object<string, string>} The ID of each image by name.
 */
export function buildImages( starters ) {
	const images = {};

	for ( const starter of new Set( starters ) ) {
		const name = `ckeditor-skills-evals-agent-${ starter }`;

		run( 'docker', [
			'build', '--quiet', '--tag', name, '--build-arg', `STARTER=${ starter }`,
			'--file', upath.join( EVALS_DIRECTORY, 'environments', 'agent', 'Dockerfile' ),
			upath.join( EVALS_DIRECTORY, 'starters' )
		] );
		images[ name ] = inspectImage( name );
	}

	run( 'docker', [ 'build', '--quiet', '--tag', VERIFIER_IMAGE, upath.join( EVALS_DIRECTORY, 'environments', 'verifier' ) ] );
	images[ VERIFIER_IMAGE ] = inspectImage( VERIFIER_IMAGE );

	return images;
}

/**
 * Copies the tasks into the output folder. With `network: 'open'`, the tasks get the public network instead of the
 * allowlists, for a Docker host whose kernel cannot enforce an allowlist (for example Docker Desktop on WSL).
 *
 * @param {object} options
 * @param {Array<string>} options.tasks
 * @param {string} options.target
 * @param {'allowlist'|'open'} options.network
 * @returns {Promise<void>}
 */
export async function copyTasks( { tasks, target, network } ) {
	for ( const task of tasks ) {
		const taskTarget = upath.join( target, task );

		await fs.cp( upath.join( EVALS_DIRECTORY, 'tasks', task ), taskTarget, { recursive: true } );

		if ( network === 'open' ) {
			const configPath = upath.join( taskTarget, 'task.toml' );
			const config = await fs.readFile( configPath, 'utf8' );

			await fs.writeFile( configPath, openNetwork( config ) );
		}
	}
}

/**
 * Replaces each allowlist of a `task.toml` with the public network.
 *
 * @param {string} config
 * @returns {string}
 */
export function openNetwork( config ) {
	return config.replace( /network_mode = "allowlist"\nallowed_hosts = \[[^\]]*\]\n/g, 'network_mode = "public"\n' );
}

/**
 * Makes the Harbor job config of one group. Each arm is one agent entry: the same agent, with or without skills.
 *
 * @param {object} options
 * @param {string} options.name The job name.
 * @param {string} options.jobsDir
 * @param {Array<string>} options.taskDirs
 * @param {object} options.agent The agent from `suite.yaml`.
 * @param {object} options.agentKwargs The agent kwargs of the group.
 * @param {Array<{arm: string, skillsDir: string|null}>} options.arms
 * @param {number} options.runs
 * @param {number} options.concurrency
 * @param {boolean} options.verify
 * @returns {object}
 */
export function makeJobConfig( { name, jobsDir, taskDirs, agent, agentKwargs, arms, runs, concurrency, verify } ) {
	return {
		schema_version: 2,
		job_name: name,
		jobs_dir: jobsDir,
		n_samples: runs,
		n_concurrent_trials: concurrency,
		quiet: true,
		// Harbor retries only the errors that leave the run without a valid result, for example an API overload. An
		// agent that fails or times out is a valid result, and a retry would hide it.
		retry: { max_retries: 2 },
		verifier: { disable: !verify },
		agents: arms.map( ( { skillsDir } ) => ( {
			name: agent.harbor.name,
			model_name: agent.harbor.model,
			kwargs: { ...agent.harbor.kwargs, ...agentKwargs },
			skills: skillsDir ? [ skillsDir ] : []
		} ) ),
		tasks: taskDirs.map( path => ( { path } ) )
	};
}

/**
 * Runs a Harbor job and waits for it.
 *
 * @param {object} options
 * @param {string} options.configPath
 * @param {string|null} options.envFile A `.env` file with the API keys for Harbor.
 * @param {string} options.logPath
 * @returns {Promise<number>} The exit code of Harbor.
 */
export async function runHarborJob( { configPath, envFile, logPath } ) {
	const args = [ 'run', '--config', configPath, '--yes' ];

	if ( envFile ) {
		args.push( '--env-file', envFile );
	}

	const log = await fs.open( logPath, 'w' );

	try {
		return await new Promise( ( resolve, reject ) => {
			const child = spawn( 'harbor', args, { stdio: [ 'ignore', log.fd, log.fd ] } );

			child.on( 'error', reject );
			child.on( 'close', code => resolve( code ) );
		} );
	} finally {
		await log.close();
	}
}

/**
 * Reads the trials of a finished job. A trial gets its arm from the skills of its agent.
 *
 * A trial is valid only when the agent finished without an error, and its verifier, if the group has one, gave the
 * rewards. Harbor also grades a run that timed out or reached a limit, but such a run is not valid here: it makes the
 * batch incomplete. The only exception is the turn limit in a group whose runs stop at the turn limit on purpose.
 *
 * @param {object} options
 * @param {string} options.jobDir
 * @param {Array<{arm: string, skillsDir: string|null}>} options.arms
 * @param {boolean} options.verify Whether the group has a verifier.
 * @param {boolean} [options.stopAtTurnLimit] Whether the runs of the group stop at the turn limit on purpose.
 * @param {object} [options.turnLimitError] The error of the agent at its turn limit: `{ type, pattern, log }`.
 * @returns {Promise<Array<object>>}
 */
export async function readTrials( { jobDir, arms, verify, stopAtTurnLimit = false, turnLimitError = null } ) {
	const trials = [];
	let entries = [];

	try {
		entries = await fs.readdir( jobDir, { withFileTypes: true } );
	} catch {
		return trials;
	}

	for ( const entry of entries.filter( entry => entry.isDirectory() ) ) {
		const dir = upath.join( jobDir, entry.name );
		const result = await readJson( upath.join( dir, 'result.json' ) );

		if ( !result ) {
			continue;
		}

		const skills = ( result.config?.agent?.skills ?? [] ).map( path => upath.resolve( path ) );
		const arm = arms.find( ( { skillsDir } ) => skillsDir ? skills.includes( upath.resolve( skillsDir ) ) : !skills.length )?.arm;
		const exception = result.exception_info;
		const expectedStop = Boolean( exception ) && stopAtTurnLimit && await isTurnLimitError( dir, exception, turnLimitError );
		const hasRewards = !verify || Object.keys( result.verifier_result?.rewards ?? {} ).length > 0;
		const valid = hasRewards && ( !exception || expectedStop );

		trials.push( {
			name: entry.name,
			dir,
			task: result.task_name,
			arm,
			startedAt: result.started_at,
			result,
			trajectory: await readJson( upath.join( dir, 'agent', 'trajectory.json' ) ),
			rewards: result.verifier_result?.rewards ?? null,
			workspace: await exists( upath.join( dir, 'artifacts', 'app' ) ) ? upath.join( dir, 'artifacts', 'app' ) : null,
			valid,
			problem: valid ? null : describeProblem( result, verify )
		} );
	}

	return trials.sort( ( a, b ) => String( a.startedAt ).localeCompare( String( b.startedAt ) ) );
}

async function isTurnLimitError( dir, exception, turnLimitError ) {
	if ( !turnLimitError || exception.exception_type !== turnLimitError.type ) {
		return false;
	}

	const pattern = new RegExp( turnLimitError.pattern );

	if ( pattern.test( String( exception.exception_message ) ) ) {
		return true;
	}

	// Harbor keeps only the end of the output in the message, so the result of the agent can be only in its log.
	try {
		return Boolean( turnLimitError.log ) && pattern.test( await fs.readFile( upath.join( dir, turnLimitError.log ), 'utf8' ) );
	} catch {
		return false;
	}
}

function describeProblem( result, verify ) {
	const exception = result.exception_info;

	if ( exception ) {
		return `${ exception.exception_type }: ${ String( exception.exception_message ).split( '\n' )[ 0 ].slice( 0, 300 ) }`;
	}

	if ( verify && !result.verifier_result?.rewards ) {
		return 'The verifier gave no rewards.';
	}

	return 'The run has no valid result.';
}

function inspectImage( name ) {
	return run( 'docker', [ 'image', 'inspect', '--format', '{{.Id}}', name ] ).trim();
}

function run( command, args ) {
	const { status, stdout, stderr, error } = spawnSync( command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 } );

	if ( error || status !== 0 ) {
		throw new Error( `\`${ command } ${ args.join( ' ' ) }\` failed: ${ error?.message ?? stderr.trim().slice( -2000 ) }` );
	}

	return stdout;
}

async function readJson( path ) {
	try {
		return JSON.parse( await fs.readFile( path, 'utf8' ) );
	} catch {
		return null;
	}
}

async function exists( path ) {
	try {
		await fs.access( path );

		return true;
	} catch {
		return false;
	}
}
