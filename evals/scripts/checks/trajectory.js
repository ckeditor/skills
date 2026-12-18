/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

// Reads the trajectories that Harbor writes for each agent in the Agent Trajectory Interchange Format (ATIF). The tool
// names stay the names of the agent, so `trajectory` in the config of each agent in `suite.yaml` tells which calls
// are skill calls, shell commands, and web fetches.

/**
 * Returns the tool calls of a trajectory in their order, each with its result.
 *
 * @param {object} trajectory An ATIF trajectory.
 * @returns {Array<{name: string, arguments: object, result: object|null}>}
 */
export function readToolCalls( trajectory ) {
	const steps = trajectory?.steps ?? [];
	const results = new Map();

	for ( const step of steps ) {
		for ( const result of step.observation?.results ?? [] ) {
			if ( result.source_call_id ) {
				results.set( result.source_call_id, result );
			}
		}
	}

	return steps.flatMap( step => ( step.tool_calls ?? [] ).map( call => ( {
		name: call.function_name,
		arguments: call.arguments ?? {},
		result: results.get( call.tool_call_id ) ?? null
	} ) ) );
}

/**
 * Returns the last text message of the agent.
 *
 * @param {object} trajectory An ATIF trajectory.
 * @returns {string}
 */
export function readFinalMessage( trajectory ) {
	for ( const step of [ ...( trajectory?.steps ?? [] ) ].reverse() ) {
		if ( step.source === 'agent' ) {
			const text = toText( step.message ).trim();

			if ( text ) {
				return text;
			}
		}
	}

	return '';
}

/**
 * Returns the number of steps of the agent, which is the number of its model responses.
 *
 * @param {object} trajectory An ATIF trajectory.
 * @returns {number}
 */
export function countAgentSteps( trajectory ) {
	return ( trajectory?.steps ?? [] ).filter( step => step.source === 'agent' ).length;
}

/**
 * Returns the skill calls of the agent whose skill name matches a pattern.
 *
 * @param {Array<object>} calls From `readToolCalls()`.
 * @param {object} agentTrajectory The `trajectory` config of the agent in `suite.yaml`.
 * @param {string} skillPattern A regular expression for the skill name.
 * @returns {Array<object>}
 */
export function findSkillCalls( calls, agentTrajectory, skillPattern ) {
	const { tools, argumentsPattern } = agentTrajectory.skillCall;
	const pattern = new RegExp( argumentsPattern.replaceAll( '{skill}', `(?:${ skillPattern })` ) );

	return calls.filter( call => tools.includes( call.name ) && pattern.test( JSON.stringify( call.arguments ) ) );
}

/**
 * Returns the shell commands of the agent with their output.
 *
 * @param {Array<object>} calls From `readToolCalls()`.
 * @param {object} agentTrajectory The `trajectory` config of the agent in `suite.yaml`.
 * @returns {Array<{command: string, output: string}>}
 */
export function findShellCommands( calls, agentTrajectory ) {
	const { tools = [], argument } = agentTrajectory.shell ?? {};
	// The tools of one agent can name the argument differently, for example `cmd` and `command`.
	const argumentNames = [ argument ].flat();

	return calls
		.filter( call => tools.includes( call.name ) )
		.map( call => {
			const command = argumentNames.map( name => call.arguments[ name ] ).find( value => value !== undefined );

			return {
				command: Array.isArray( command ) ? command.join( ' ' ) : String( command ?? '' ),
				output: toText( call.result?.content )
			};
		} );
}

const FETCH_COMMAND_PATTERN = /\b(?:curl|wget)\b/;
// A URL can have `&`, so a single `&` does not divide the commands.
const COMMAND_SEPARATOR_PATTERN = /\|\|?|;|&&|\n/;
const URL_PATTERN = /https?:\/\/[^\s"'`<>|;)\\]+/g;
// curl follows redirects only with `-L` (also in a group such as `-fsSL`) or `--location`. wget always follows them.
const FOLLOW_PATTERN = /(?:^|\s)-[a-zA-Z]*L[a-zA-Z]*(?=\s|$)|--location\b|\bwget\b/;

/**
 * Returns the URLs that the agent fetched with `curl` or `wget` in its shell commands, and whether the command
 * follows redirects. It reads each command of a pipeline or a list separately. The trajectory has no HTTP status of
 * a shell command, so the check repeats the request. A URL with a shell variable or a brace cannot be repeated, so it
 * is left out.
 *
 * @param {Array<object>} calls From `readToolCalls()`.
 * @param {object} agentTrajectory The `trajectory` config of the agent in `suite.yaml`.
 * @returns {Array<{url: string, follow: boolean}>}
 */
export function findShellFetches( calls, agentTrajectory ) {
	return findShellCommands( calls, agentTrajectory )
		.flatMap( ( { command } ) => command.split( COMMAND_SEPARATOR_PATTERN ) )
		.filter( segment => FETCH_COMMAND_PATTERN.test( segment ) )
		.flatMap( segment => {
			const follow = FOLLOW_PATTERN.test( segment );

			return ( segment.match( URL_PATTERN ) ?? [] )
				.filter( url => !/[${}]/.test( url ) )
				.map( url => ( { url, follow } ) );
		} );
}

/**
 * Returns the web fetches of the agent. A fetch is successful when it did not fail and its status code, if the
 * trajectory has one, is under 400.
 *
 * @param {Array<object>} calls From `readToolCalls()`.
 * @param {object} agentTrajectory The `trajectory` config of the agent in `suite.yaml`.
 * @returns {Array<{url: string, status: number|null, ok: boolean}>}
 */
export function findWebFetches( calls, agentTrajectory ) {
	const { tools = [], argument, statusPath } = agentTrajectory.webFetch ?? {};

	return calls
		.filter( call => tools.includes( call.name ) )
		.map( call => {
			const extra = call.result?.extra ?? {};
			const status = statusPath ? getPath( extra, statusPath ) : null;
			const failed = !call.result || extra.tool_result_is_error === true;

			return {
				url: String( call.arguments[ argument ] ?? '' ),
				status: Number.isInteger( status ) ? status : null,
				ok: !failed && !( Number.isInteger( status ) && status >= 400 )
			};
		} );
}

function toText( content ) {
	if ( typeof content === 'string' ) {
		return content;
	}

	if ( Array.isArray( content ) ) {
		return content.map( part => typeof part === 'string' ? part : part?.text ?? '' ).join( '\n' );
	}

	return '';
}

function getPath( object, path ) {
	return path.split( '.' ).reduce( ( value, key ) => value?.[ key ], object );
}
