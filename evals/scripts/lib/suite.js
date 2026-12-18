/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import upath from 'upath';
import { load as loadYaml } from 'js-yaml';

export const EVALS_DIRECTORY = upath.join( import.meta.dirname, '..', '..' );

export const ARMS = [ 'skill', 'baseline', 'no-skill' ];

const CHECK_TYPES = [ 'pass-fail', 'metric' ];
const DIRECTIONS = [ 'lower', 'higher' ];
const ROLES = [ 'alarm', 'signal' ];
const CHECK_KINDS = {
	'skill-call': [ 'skill', 'expect' ],
	'shell-command': [ 'pattern' ],
	'file-pattern': [ 'file', 'pattern', 'expect' ],
	'verifier-reward': [ 'reward' ],
	'judge': [ 'rubric', 'input' ],
	'docs-fetches': [ 'origins', 'pathPattern' ],
	'metric': [ 'metric' ]
};
const METRICS = [ 'output-tokens', 'total-tokens', 'turns', 'minutes' ];

// The files that can change the results. A change in them gives a new baseline key. The other scripts only run the
// suite, compare the results, and write the report, so a change in them keeps the stored baselines.
const KEY_PATHS = [ 'suite.yaml', 'tasks', 'starters', 'environments', 'judges', 'scripts/checks' ];

/**
 * Reads `suite.yaml`, makes sure that it is valid, and resolves the rubrics of the judge.
 *
 * @param {object} [options]
 * @param {string} [options.cwd] The `evals/` folder.
 * @returns {Promise<object>}
 */
export async function loadSuite( { cwd = EVALS_DIRECTORY } = {} ) {
	const suite = loadYaml( await fs.readFile( upath.join( cwd, 'suite.yaml' ), 'utf8' ) );
	const problems = [];
	const taskNames = await listTaskNames( cwd );
	const groupOfTask = new Map();

	if ( !Number.isInteger( suite.runs ) || suite.runs < 1 ) {
		problems.push( '`runs` must be a positive integer.' );
	}

	if ( !Number.isInteger( suite.concurrency ) || suite.concurrency < 1 ) {
		problems.push( '`concurrency` must be a positive integer.' );
	}

	const agentNames = Object.keys( suite.agents ?? {} );

	if ( !agentNames.length ) {
		problems.push( '`agents` must list at least one agent.' );
	}

	for ( const [ name, agent ] of Object.entries( suite.agents ?? {} ) ) {
		if ( !agent.harbor?.name || !agent.harbor?.model ) {
			problems.push( `The agent "${ name }" needs \`harbor.name\` and \`harbor.model\`.` );
		}

		if ( !agent.trajectory?.skillCall?.tools?.length || !agent.trajectory?.skillCall?.argumentsPattern ) {
			problems.push( `The agent "${ name }" needs \`trajectory.skillCall.tools\` and \`trajectory.skillCall.argumentsPattern\`.` );
		}

		for ( const group of agent.groups ?? [] ) {
			if ( !suite.groups?.[ group ] ) {
				problems.push( `The agent "${ name }" lists the group "${ group }", which does not exist.` );
			}
		}

		if ( agent.turnLimitError && ( !agent.turnLimitError.type || !agent.turnLimitError.pattern ) ) {
			problems.push( `The \`turnLimitError\` of the agent "${ name }" needs \`type\` and \`pattern\`.` );
		}
	}

	for ( const [ name, group ] of Object.entries( suite.groups ?? {} ) ) {
		for ( const arm of group.arms ?? [] ) {
			if ( arm === 'baseline' || !ARMS.includes( arm ) ) {
				problems.push( `The group "${ name }" lists the arm "${ arm }". Use \`skill\` and \`no-skill\`.` );
			}
		}

		if ( !group.arms?.includes( 'skill' ) ) {
			problems.push( `The group "${ name }" must have the \`skill\` arm.` );
		}

		if ( group.stopAtTurnLimit !== undefined && typeof group.stopAtTurnLimit !== 'boolean' ) {
			problems.push( `The group "${ name }" has a \`stopAtTurnLimit\` that is not \`true\` or \`false\`.` );
		}

		for ( const task of group.tasks ?? [] ) {
			if ( !taskNames.includes( task ) ) {
				problems.push( `The group "${ name }" lists the task "${ task }", but \`tasks/${ task }/\` does not exist.` );
			}

			if ( groupOfTask.has( task ) ) {
				problems.push( `The task "${ task }" is in the groups "${ groupOfTask.get( task ) }" and "${ name }".` );
			}

			groupOfTask.set( task, name );
		}
	}

	for ( const [ id, check ] of Object.entries( suite.checks ?? {} ) ) {
		const where = `The check "${ id }"`;

		if ( !CHECK_TYPES.includes( check.type ) ) {
			problems.push( `${ where } has the type "${ check.type }". Use one of: ${ CHECK_TYPES.join( ', ' ) }.` );
		}

		if ( !DIRECTIONS.includes( check.direction ) ) {
			problems.push( `${ where } has the direction "${ check.direction }". Use one of: ${ DIRECTIONS.join( ', ' ) }.` );
		}

		if ( !ROLES.includes( check.role ) ) {
			problems.push( `${ where } has the role "${ check.role }". Use one of: ${ ROLES.join( ', ' ) }.` );
		}

		if ( check.type === 'metric' && check.role === 'alarm' ) {
			problems.push( `${ where } is a metric. A metric can only be a signal, because the suite does not test metrics.` );
		}

		if ( !( check.kind in CHECK_KINDS ) ) {
			problems.push( `${ where } has the kind "${ check.kind }". Use one of: ${ Object.keys( CHECK_KINDS ).join( ', ' ) }.` );
		} else {
			for ( const parameter of CHECK_KINDS[ check.kind ] ) {
				if ( check[ parameter ] === undefined ) {
					problems.push( `${ where } needs the parameter \`${ parameter }\`.` );
				}
			}
		}

		if ( check.kind === 'metric' && !METRICS.includes( check.metric ) ) {
			problems.push( `${ where } has the metric "${ check.metric }". Use one of: ${ METRICS.join( ', ' ) }.` );
		}

		if ( check.kind === 'docs-fetches' && check.origins !== undefined && !isOriginList( check.origins ) ) {
			problems.push( `${ where } needs \`origins\` as a list of origins without a path, for example \`https://ckeditor.com\`.` );
		}

		if ( !check.tasks?.length ) {
			problems.push( `${ where } lists no tasks.` );
		}

		for ( const task of check.tasks ?? [] ) {
			if ( !groupOfTask.has( task ) ) {
				problems.push( `${ where } lists the task "${ task }", which is in no group.` );
			}
		}

		for ( const arm of check.arms ?? [] ) {
			if ( !ARMS.includes( arm ) ) {
				problems.push( `${ where } lists the arm "${ arm }". Use one of: ${ ARMS.join( ', ' ) }.` );
			}
		}

		if ( check.kind === 'judge' ) {
			try {
				check.rubricText = await fs.readFile( upath.join( cwd, check.rubric ), 'utf8' );
			} catch {
				problems.push( `${ where } uses the rubric "${ check.rubric }", which does not exist.` );
			}
		}
	}

	if ( problems.length ) {
		throw new Error( `The suite in ${ upath.join( cwd, 'suite.yaml' ) } is not valid:\n${ problems.map( problem => `- ${ problem }` ).join( '\n' ) }` );
	}

	return {
		...suite,
		alpha: suite.alpha ?? 0.05,
		defaultAgent: agentNames[ 0 ],
		groupOfTask
	};
}

/**
 * Returns the checks that apply to a task in an arm, with their IDs.
 *
 * @param {object} suite
 * @param {string} task
 * @param {string} arm
 * @returns {Array<object>}
 */
export function checksFor( suite, task, arm ) {
	return Object.entries( suite.checks )
		.filter( ( [ , check ] ) => check.tasks.includes( task ) && ( !check.arms || check.arms.includes( arm ) ) )
		.map( ( [ id, check ] ) => ( { id, ...check } ) );
}

/**
 * Makes a hash of the files in `evals/` that can change the results (`KEY_PATHS`).
 *
 * @param {object} [options]
 * @param {string} [options.cwd] The `evals/` folder.
 * @returns {Promise<string>}
 */
export async function hashSuiteFiles( { cwd = EVALS_DIRECTORY } = {} ) {
	const hash = createHash( 'sha256' );
	const files = ( await fs.readdir( cwd, { recursive: true, withFileTypes: true } ) )
		.filter( entry => entry.isFile() )
		.map( entry => upath.relative( cwd, upath.join( entry.parentPath, entry.name ) ) )
		.filter( file => KEY_PATHS.some( path => file === path || file.startsWith( `${ path }/` ) ) )
		.filter( file => !file.split( '/' ).includes( 'node_modules' ) )
		.sort();

	for ( const file of files ) {
		hash.update( `${ file }\0` );
		hash.update( await fs.readFile( upath.join( cwd, file ) ) );
		hash.update( '\0' );
	}

	return hash.digest( 'hex' );
}

/**
 * Makes the baseline key: results with the same key are comparable. The suite hash covers the agents, the models, and
 * the judge settings of `suite.yaml`, so the key changes with them. A batch without the judge keeps the key, because
 * its other checks stay comparable.
 *
 * @param {object} options
 * @param {string} options.suiteHash
 * @param {string} options.agent The name of the agent in the suite.
 * @param {string} options.harborVersion
 * @returns {string}
 */
export function makeBaselineKey( { suiteHash, agent, harborVersion } ) {
	return createHash( 'sha256' )
		.update( JSON.stringify( { suiteHash, agent, harborVersion } ) )
		.digest( 'hex' )
		.slice( 0, 16 );
}

async function listTaskNames( cwd ) {
	try {
		const entries = await fs.readdir( upath.join( cwd, 'tasks' ), { withFileTypes: true } );

		return entries.filter( entry => entry.isDirectory() ).map( entry => entry.name );
	} catch {
		return [];
	}
}

function isOriginList( origins ) {
	return Array.isArray( origins ) && origins.length > 0 && origins.every( origin => {
		try {
			return new URL( origin ).origin === origin;
		} catch {
			return false;
		}
	} );
}
