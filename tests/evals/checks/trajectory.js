/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { describe, expect, it } from 'vitest';
import {
	countAgentSteps,
	findShellCommands,
	findShellFetches,
	findSkillCalls,
	findWebFetches,
	readFinalMessage,
	readToolCalls
} from '../../../evals/scripts/checks/trajectory.js';
import { CLAUDE_CODE_TRAJECTORY, makeTrajectory } from '../_utils/trajectory.js';

describe( 'evals/scripts/checks/trajectory', () => {
	describe( 'readToolCalls()', () => {
		it( 'should return each tool call with its result', () => {
			const calls = readToolCalls( makeTrajectory( [
				{ tool: 'Bash', arguments: { command: 'ls' }, content: 'src' },
				{ message: 'Done.' }
			] ) );

			expect( calls ).to.have.length( 1 );
			expect( calls[ 0 ].name ).to.equal( 'Bash' );
			expect( calls[ 0 ].arguments ).to.deep.equal( { command: 'ls' } );
			expect( calls[ 0 ].result.content ).to.equal( 'src' );
		} );

		it( 'should give a call without a result the result null', () => {
			const trajectory = makeTrajectory( [ { tool: 'Bash', arguments: { command: 'ls' } } ] );

			delete trajectory.steps[ 1 ].observation;

			expect( readToolCalls( trajectory )[ 0 ].result ).to.equal( null );
		} );
	} );

	describe( 'readFinalMessage()', () => {
		it( 'should return the last text of the agent', () => {
			const trajectory = makeTrajectory( [
				{ message: 'First.' },
				{ message: 'Last.' },
				{ tool: 'Bash', arguments: { command: 'ls' } }
			] );

			expect( readFinalMessage( trajectory ) ).to.equal( 'Last.' );
		} );

		it( 'should read a message with content parts', () => {
			const trajectory = makeTrajectory( [] );

			trajectory.steps.push( { step_id: 2, source: 'agent', message: [ { type: 'text', text: 'Part.' } ] } );

			expect( readFinalMessage( trajectory ) ).to.equal( 'Part.' );
		} );

		it( 'should return an empty string when the agent wrote no text', () => {
			expect( readFinalMessage( makeTrajectory( [] ) ) ).to.equal( '' );
		} );
	} );

	describe( 'countAgentSteps()', () => {
		it( 'should count the steps of the agent', () => {
			expect( countAgentSteps( makeTrajectory( [ { message: 'A.' }, { message: 'B.' } ] ) ) ).to.equal( 2 );
		} );
	} );

	describe( 'findSkillCalls()', () => {
		const calls = readToolCalls( makeTrajectory( [
			{ tool: 'Skill', arguments: { skill: 'ckeditor:ckeditor-update' } },
			{ tool: 'Read', arguments: { file_path: '/root/.claude/skills/ckeditor/SKILL.md' } }
		] ) );

		it( 'should find a call of the skill with the prefix of the plugin', () => {
			expect( findSkillCalls( calls, CLAUDE_CODE_TRAJECTORY, 'ckeditor-update' ) ).to.have.length( 1 );
		} );

		it( 'should not match a skill whose name only starts with the pattern', () => {
			expect( findSkillCalls( calls, CLAUDE_CODE_TRAJECTORY, 'ckeditor' ) ).to.have.length( 0 );
		} );

		it( 'should find any CKEditor skill with a pattern', () => {
			expect( findSkillCalls( calls, CLAUDE_CODE_TRAJECTORY, 'ckeditor(?:-[a-z0-9-]+)?' ) ).to.have.length( 1 );
		} );

		it( 'should find a call without the prefix of a plugin', () => {
			const plain = readToolCalls( makeTrajectory( [ { tool: 'Skill', arguments: { skill: 'ckeditor' } } ] ) );

			expect( findSkillCalls( plain, CLAUDE_CODE_TRAJECTORY, 'ckeditor' ) ).to.have.length( 1 );
		} );

		it( 'should count only the tools of the config', () => {
			expect( findSkillCalls( calls, { skillCall: { tools: [ 'Other' ], argumentsPattern: '{skill}' } }, 'ckeditor' ) ).to.have.length( 0 );
		} );

		it( 'should find the skills that Codex reads with shell commands, with the patterns of `suite.yaml`', () => {
			const codex = {
				skillCall: { tools: [ 'exec', 'exec_command', 'shell', 'shell_command' ], argumentsPattern: 'skills/{skill}/SKILL\\.md' }
			};
			// Codex 0.177 runs the commands from JavaScript in its `exec` tool. This is the shape of a real call.
			const codexCalls = readToolCalls( makeTrajectory( [
				{ tool: 'exec', arguments: { input: 'text(await tools.exec_command({cmd:"cat /root/.agents/skills/ckeditor-update/SKILL.md; rg --files"}))\n' } },
				{ tool: 'shell', arguments: { command: [ 'bash', '-lc', 'cat /root/.agents/skills/ckeditor-bundle/SKILL.md' ] } }
			] ) );

			expect( findSkillCalls( codexCalls, codex, 'ckeditor-update' ) ).to.have.length( 1 );
			expect( findSkillCalls( codexCalls, codex, 'ckeditor-bundle' ) ).to.have.length( 1 );
			expect( findSkillCalls( codexCalls, codex, 'ckeditor' ) ).to.have.length( 0 );
		} );

		it( 'should match a skill that an agent reads from a file, with a pattern on the path', () => {
			const config = { skillCall: { tools: [ 'Read' ], argumentsPattern: 'skills/{skill}/SKILL\\.md' } };

			expect( findSkillCalls( calls, config, 'ckeditor' ) ).to.have.length( 1 );
		} );
	} );

	describe( 'findShellCommands()', () => {
		it( 'should return the commands with their output', () => {
			const calls = readToolCalls( makeTrajectory( [
				{ tool: 'Bash', arguments: { command: 'npm run build' }, content: '✓ built in 812ms' },
				{ tool: 'Read', arguments: { file_path: 'a' } }
			] ) );

			expect( findShellCommands( calls, CLAUDE_CODE_TRAJECTORY ) ).to.deep.equal( [
				{ command: 'npm run build', output: '✓ built in 812ms' }
			] );
		} );

		it( 'should read the command from the first argument of the config that the call has', () => {
			const calls = readToolCalls( makeTrajectory( [
				{ tool: 'exec_command', arguments: { cmd: 'npm install ckeditor5' } },
				{ tool: 'shell', arguments: { command: [ 'npm', 'run', 'build' ] } }
			] ) );
			const config = { shell: { tools: [ 'exec_command', 'shell' ], argument: [ 'cmd', 'command' ] } };

			expect( findShellCommands( calls, config ).map( ( { command } ) => command ) ).to.deep.equal( [ 'npm install ckeditor5', 'npm run build' ] );
		} );

		it( 'should join a command that is an array', () => {
			const calls = readToolCalls( makeTrajectory( [ { tool: 'shell', arguments: { command: [ 'bash', '-lc', 'npm i' ] } } ] ) );

			expect( findShellCommands( calls, { shell: { tools: [ 'shell' ], argument: 'command' } } )[ 0 ].command ).to.equal( 'bash -lc npm i' );
		} );
	} );

	describe( 'findShellFetches()', () => {
		it( 'should find the URLs of curl and wget, and whether each command of a pipeline or a list follows redirects', () => {
			const calls = readToolCalls( makeTrajectory( [
				{ tool: 'Bash', arguments: { command: 'curl -sL -H "Accept: text/markdown" "https://ckeditor.com/docs/a.md?utm_source=x" | head -50' } },
				{ tool: 'Bash', arguments: { command: 'curl -s https://ckeditor.com/docs/b.md' } },
				{ tool: 'Bash', arguments: { command: 'curl --location \'https://ckeditor.com/llms.txt\'; curl -fsS https://ckeditor.com/docs/c.md' } },
				{ tool: 'Bash', arguments: { command: 'wget -qO- https://ckeditor.com/docs/d.md' } },
				{ tool: 'Bash', arguments: { command: 'npm view ckeditor5 && echo https://ckeditor.com/docs/e.md' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL "https://ckeditor.com/docs/f.md?a=1&b=2" | grep "https://ckeditor.com/docs/g.md"' } }
			] ) );

			expect( findShellFetches( calls, CLAUDE_CODE_TRAJECTORY ) ).to.deep.equal( [
				{ url: 'https://ckeditor.com/docs/a.md?utm_source=x', follow: true },
				{ url: 'https://ckeditor.com/docs/b.md', follow: false },
				{ url: 'https://ckeditor.com/llms.txt', follow: true },
				{ url: 'https://ckeditor.com/docs/c.md', follow: false },
				{ url: 'https://ckeditor.com/docs/d.md', follow: true },
				{ url: 'https://ckeditor.com/docs/f.md?a=1&b=2', follow: true }
			] );
		} );

		it( 'should leave out a URL with a shell variable, because the check cannot repeat it', () => {
			const calls = readToolCalls( makeTrajectory( [
				{ tool: 'Bash', arguments: { command: 'for p in a b; do curl -sL "https://ckeditor.com/docs/$p.md"; done' } }
			] ) );

			expect( findShellFetches( calls, CLAUDE_CODE_TRAJECTORY ) ).to.deep.equal( [] );
		} );

		it( 'should find the URLs in the JavaScript of the exec tool of Codex', () => {
			const codex = { shell: { tools: [ 'exec' ], argument: [ 'input', 'cmd' ] } };
			const calls = readToolCalls( makeTrajectory( [
				{ tool: 'exec', arguments: { input: 'text(await tools.exec_command({cmd:"curl -fsSL \'https://ckeditor.com/docs/cs/llms.txt\' | rg -i bundle"}))\n' } }
			] ) );

			expect( findShellFetches( calls, codex ) ).to.deep.equal( [ { url: 'https://ckeditor.com/docs/cs/llms.txt', follow: true } ] );
		} );
	} );

	describe( 'findWebFetches()', () => {
		it( 'should mark a fetch with a status under 400 as successful', () => {
			const calls = readToolCalls( makeTrajectory( [ { tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/a.md' }, metadata: { code: 200 } } ] ) );

			expect( findWebFetches( calls, CLAUDE_CODE_TRAJECTORY ) ).to.deep.equal( [ { url: 'https://ckeditor.com/docs/a.md', status: 200, ok: true } ] );
		} );

		it( 'should mark a fetch with HTTP 404 as failed', () => {
			const calls = readToolCalls( makeTrajectory( [ { tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/b.md' }, metadata: { code: 404 } } ] ) );

			expect( findWebFetches( calls, CLAUDE_CODE_TRAJECTORY )[ 0 ] ).to.include( { status: 404, ok: false } );
		} );

		it( 'should mark a fetch with an error result as failed', () => {
			const calls = readToolCalls( makeTrajectory( [ { tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/c' }, error: true } ] ) );

			expect( findWebFetches( calls, CLAUDE_CODE_TRAJECTORY )[ 0 ] ).to.include( { status: null, ok: false } );
		} );
	} );
} );
