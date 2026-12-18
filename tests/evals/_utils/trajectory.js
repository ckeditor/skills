/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/**
 * Makes an ATIF trajectory in the shape that Harbor writes for Claude Code: each tool call in an agent step, and its
 * result in the observation of the same step.
 *
 * @param {Array<object>} items Each item is `{ message }` for a text message of the agent, or
 * `{ tool, arguments, content, metadata, error }` for a tool call with its result.
 * @returns {object}
 */
export function makeTrajectory( items ) {
	const steps = [ { step_id: 1, source: 'user', message: 'The task.' } ];

	items.forEach( ( item, index ) => {
		const step = { step_id: steps.length + 1, source: 'agent', message: item.message ?? '' };

		if ( item.tool ) {
			const id = `call_${ index }`;

			step.tool_calls = [ { tool_call_id: id, function_name: item.tool, arguments: item.arguments ?? {} } ];
			step.observation = {
				results: [ {
					source_call_id: id,
					content: item.content ?? '',
					extra: {
						...( item.metadata ? { tool_result_metadata: { tool_use_result: item.metadata } } : {} ),
						...( item.error ? { tool_result_is_error: true } : {} )
					}
				} ]
			};
		}

		steps.push( step );
	} );

	return { schema_version: 'ATIF-v1.8', agent: { name: 'claude-code', version: '2.1.346' }, steps };
}

// The `trajectory` config of Claude Code in `evals/suite.yaml`.
export const CLAUDE_CODE_TRAJECTORY = {
	skillCall: { tools: [ 'Skill' ], argumentsPattern: '"(?:[a-z0-9-]+:)?{skill}"' },
	shell: { tools: [ 'Bash' ], argument: 'command' },
	webFetch: { tools: [ 'WebFetch' ], argument: 'url', statusPath: 'tool_result_metadata.tool_use_result.code' }
};
