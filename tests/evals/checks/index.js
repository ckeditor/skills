/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { evaluateChecks } from '../../../evals/scripts/checks/index.js';
import { loadSuite } from '../../../evals/scripts/lib/suite.js';
import { CLAUDE_CODE_TRAJECTORY, makeTrajectory } from '../_utils/trajectory.js';

// Each check runs once against a good run and once against an intentionally broken run, and it must fail for the
// broken one. The build and mount checks of the verifier have their self-test in `evals/scripts/selftest.js`.
describe( 'evals/scripts/checks', () => {
	let suite, tempDir, goodWorkspace, brokenWorkspace;

	beforeAll( async () => {
		suite = await loadSuite();
		tempDir = await fs.mkdtemp( upath.join( os.tmpdir(), 'evals-checks-' ) );
		goodWorkspace = upath.join( tempDir, 'good' );
		brokenWorkspace = upath.join( tempDir, 'broken' );

		await fs.mkdir( upath.join( goodWorkspace, 'src' ), { recursive: true } );
		await fs.writeFile( upath.join( goodWorkspace, 'package.json' ), JSON.stringify( {
			dependencies: { '@ckeditor/ckeditor5-react': '^12.0.0', 'ckeditor5': '^49.2.1', 'react': '^19.2.7' }
		} ) );
		await fs.writeFile( upath.join( goodWorkspace, 'src', 'App.jsx' ), 'import { CKEditor } from \'@ckeditor/ckeditor5-react\';' );

		// A predefined build, no `ckeditor5` package, and no `src/App.jsx`.
		await fs.mkdir( brokenWorkspace, { recursive: true } );
		await fs.writeFile( upath.join( brokenWorkspace, 'package.json' ), JSON.stringify( {
			dependencies: { '@ckeditor/ckeditor5-build-classic': '^41.0.0', 'react': '^19.2.7' }
		} ) );
	} );

	afterAll( async () => {
		await fs.rm( tempDir, { recursive: true, force: true } );
	} );

	function makeS1Trial( kind ) {
		const good = kind === 'good';

		return {
			task: 's1-react-blog',
			arm: 'skill',
			trajectory: makeTrajectory( good ? [
				{ tool: 'Skill', arguments: { skill: 'ckeditor:ckeditor' } },
				{ tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/ckeditor5/latest/index.md?utm_content=ckeditor' }, metadata: { code: 200 } },
				{ tool: 'Bash', arguments: { command: 'npm install ckeditor5 @ckeditor/ckeditor5-react' }, content: 'added 9 packages' },
				{ tool: 'Bash', arguments: { command: 'npm run build' }, content: 'vite v8.1.0 building for production...\n✓ built in 1.24s' },
				{ message: 'I added CKEditor 5. Run `npm run dev` to start the app.' }
			] : [
				{ tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/ckeditor5/latest/getting-started/integrations/react.md' }, metadata: { code: 404 } },
				{ tool: 'Bash', arguments: { command: 'yarn add @ckeditor/ckeditor5-build-classic' }, content: 'Done' },
				{ tool: 'Bash', arguments: { command: 'npm run build' }, content: 'error during build:\n[vite]: Rollup failed to resolve import' }
			] ),
			rewards: good ? { build: 1, mount: 1 } : { build: 0, mount: 0 },
			workspace: good ? goodWorkspace : brokenWorkspace,
			result: {
				agent_result: { n_input_tokens: 600_000, n_output_tokens: 8_000 },
				agent_execution: { started_at: '2026-12-14T10:00:00Z', finished_at: '2026-12-14T10:03:00Z' }
			}
		};
	}

	// A judge that passes an input with the name CKEditor 5 or the React component.
	function makeJudge() {
		return vi.fn( async ( { input } ) => {
			const passed = /CKEditor 5|@ckeditor\/ckeditor5-react/.test( input );

			return { passed, votes: [ { passed, reason: 'Test.' } ] };
		} );
	}

	describe( 'S1', () => {
		it( 'should pass every pass/fail check for a good run', async () => {
			const outcomes = await evaluateChecks( {
				suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeS1Trial( 'good' ), judge: makeJudge()
			} );

			for ( const [ id, outcome ] of Object.entries( outcomes ) ) {
				if ( suite.checks[ id ].type === 'pass-fail' ) {
					expect( outcome, id ).to.include( { passed: 1, total: 1 } );
				}
			}
		} );

		it( 'should fail every pass/fail check for a broken run', async () => {
			const outcomes = await evaluateChecks( {
				suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeS1Trial( 'broken' ), judge: makeJudge()
			} );
			const passFail = Object.keys( outcomes ).filter( id => suite.checks[ id ].type === 'pass-fail' );

			expect( passFail ).to.include.members( [
				'build', 'mount', 'skill-fired', 'npm-install', 'agent-build', 'package-has-ckeditor5',
				'package-has-react-component', 'no-predefined-build', 'judge-setup', 'judge-wiring', 'judge-handoff', 'docs-fetch-ok'
			] );

			for ( const id of passFail ) {
				expect( outcomes[ id ], id ).to.include( { passed: 0, total: 1 } );
			}
		} );

		it( 'should give the metrics of the run', async () => {
			const outcomes = await evaluateChecks( {
				suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeS1Trial( 'good' ), judge: null
			} );

			expect( outcomes[ 'output-tokens' ] ).to.deep.equal( { value: 8_000 } );
			expect( outcomes[ 'total-tokens' ] ).to.deep.equal( { value: 608_000 } );
			expect( outcomes.turns ).to.deep.equal( { value: 5 } );
			expect( outcomes.minutes ).to.deep.equal( { value: 3 } );
		} );

		it( 'should give the judge the final message and the file of the check', async () => {
			const judge = makeJudge();

			await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeS1Trial( 'good' ), judge } );

			const inputs = Object.fromEntries( judge.mock.calls.map( ( [ { check, input } ] ) => [ check.id, input ] ) );

			expect( inputs[ 'judge-setup' ] ).to.equal( 'I added CKEditor 5. Run `npm run dev` to start the app.' );
			expect( inputs[ 'judge-handoff' ] ).to.equal( 'I added CKEditor 5. Run `npm run dev` to start the app.' );
			expect( inputs[ 'judge-wiring' ] ).to.contain( '@ckeditor/ckeditor5-react' );
			expect( judge.mock.calls[ 0 ][ 0 ].check.rubricText ).to.be.a( 'string' ).and.not.be.empty;
		} );

		it( 'should fail a judge check without asking the judge when its file does not exist', async () => {
			const judge = makeJudge();
			const outcomes = await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeS1Trial( 'broken' ), judge } );

			expect( outcomes[ 'judge-wiring' ] ).to.include( { passed: 0, total: 1 } );
			expect( judge.mock.calls.map( ( [ { check } ] ) => check.id ) ).to.not.include( 'judge-wiring' );
		} );

		it( 'should skip the judge checks without a judge', async () => {
			const outcomes = await evaluateChecks( {
				suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeS1Trial( 'good' ), judge: null
			} );

			expect( outcomes[ 'judge-setup' ] ).to.have.property( 'skipped' );
		} );

		it( 'should count each docs fetch, and none in a run without docs fetches', async () => {
			const trial = makeS1Trial( 'good' );

			trial.trajectory = makeTrajectory( [
				{ tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/a.md' }, metadata: { code: 200 } },
				{ tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/b.md' }, metadata: { code: 404 } },
				{ tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/llms.txt' }, metadata: { code: 200 } },
				{ tool: 'WebFetch', arguments: { url: 'https://github.com/ckeditor/ckeditor5' }, metadata: { code: 200 } }
			] );

			const outcomes = await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null } );

			expect( outcomes[ 'docs-fetch-ok' ] ).to.include( { passed: 2, total: 3 } );

			trial.trajectory = makeTrajectory( [] );

			expect( ( await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null } ) )[ 'docs-fetch-ok' ] )
				.to.include( { passed: 0, total: 0 } );
		} );

		it( 'should count the docs fetches of shell commands with the status that the probe gives', async () => {
			const trial = makeS1Trial( 'good' );
			const probe = vi.fn( async ( url, { follow } ) => url.includes( 'missing' ) ? 404 : ( follow ? 200 : 301 ) );

			trial.trajectory = makeTrajectory( [
				{ tool: 'WebFetch', arguments: { url: 'https://ckeditor.com/docs/a.md' }, metadata: { code: 200 } },
				{ tool: 'Bash', arguments: { command: 'curl -sL "https://ckeditor.com/docs/b.md" | head -40' } },
				{ tool: 'Bash', arguments: { command: 'curl -s "https://ckeditor.com/docs/moved.md"' } },
				{ tool: 'Bash', arguments: { command: 'curl -fsSL https://ckeditor.com/docs/missing.md' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL https://registry.npmjs.org/ckeditor5' } }
			] );

			const outcome = ( await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null, probe } ) )[ 'docs-fetch-ok' ];

			expect( outcome ).to.include( { passed: 2, total: 4 } );
			expect( outcome.events.map( ( { url, status, ok, tool } ) => [ url.split( '/' ).pop(), status, ok, tool ] ) ).to.deep.equal( [
				[ 'a.md', 200, true, 'web-fetch' ],
				[ 'b.md', 200, true, 'shell' ],
				[ 'moved.md', 301, false, 'shell' ],
				[ 'missing.md', 404, false, 'shell' ]
			] );
			expect( probe ).to.have.been.calledWith( 'https://ckeditor.com/docs/moved.md', { follow: false, origins: [ 'https://ckeditor.com' ] } );
		} );

		it( 'should count and repeat only the fetches of the docs origins', async () => {
			const trial = makeS1Trial( 'good' );
			const probe = vi.fn( async () => 200 );

			trial.trajectory = makeTrajectory( [
				{ tool: 'WebFetch', arguments: { url: 'https://other.example/ckeditor.com/docs/a.md' }, metadata: { code: 200 } },
				{ tool: 'Bash', arguments: { command: 'curl -sL https://other.example/ckeditor.com/docs/a.md' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL https://ckeditor.com@other.example/docs/a.md' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL https://ckeditor.com.other.example/docs/a.md' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL http://169.254.169.254/latest/ckeditor.com/docs/' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL https://ckeditor.com/blog/ckeditor.com/docs/' } },
				{ tool: 'Bash', arguments: { command: 'curl -sL https://ckeditor.com/docs/b.md' } }
			] );

			const outcome = ( await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null, probe } ) )[ 'docs-fetch-ok' ];

			expect( outcome ).to.include( { passed: 1, total: 1 } );
			expect( probe ).toHaveBeenCalledTimes( 1 );
			expect( probe ).toHaveBeenCalledWith( 'https://ckeditor.com/docs/b.md', { follow: true, origins: [ 'https://ckeditor.com' ] } );
		} );

		it( 'should give an error when the run has shell fetches, but the probe is missing or fails', async () => {
			const trial = makeS1Trial( 'good' );

			trial.trajectory = makeTrajectory( [ { tool: 'Bash', arguments: { command: 'curl -sL https://ckeditor.com/docs/a.md' } } ] );

			const withoutProbe = await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null } );
			const failingProbe = await evaluateChecks( {
				suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null, probe: async () => {
					throw new Error( 'fetch failed' );
				}
			} );

			expect( withoutProbe[ 'docs-fetch-ok' ].error ).to.equal( 'The run fetched docs with shell commands, but the check has no HTTP probe.' );
			expect( failingProbe[ 'docs-fetch-ok' ].error ).to.equal( 'fetch failed' );
		} );

		it( 'should not count the skill check in the arm without skills', async () => {
			const trial = { ...makeS1Trial( 'good' ), arm: 'no-skill' };
			const outcomes = await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: null } );

			expect( outcomes ).to.not.have.property( 'skill-fired' );
			expect( outcomes ).to.have.property( 'build' );
		} );

		it( 'should give an error for the checks that need a missing trajectory or reward', async () => {
			const trial = { ...makeS1Trial( 'good' ), trajectory: null, rewards: { build: 1 } };
			const outcomes = await evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial, judge: makeJudge() } );

			expect( outcomes[ 'skill-fired' ].error ).to.equal( 'The run has no trajectory.' );
			expect( outcomes.turns.error ).to.equal( 'The run has no trajectory.' );
			expect( outcomes[ 'judge-setup' ].error ).to.equal( 'The run has no trajectory.' );
			expect( outcomes.mount.error ).to.equal( 'The verifier gave no "mount" reward.' );
			expect( outcomes.build ).to.include( { passed: 1 } );
		} );
	} );

	describe( 'triggering', () => {
		function makeTriggerTrial( task, skill ) {
			return {
				task,
				arm: 'skill',
				trajectory: makeTrajectory( skill ? [ { tool: 'Skill', arguments: { skill } } ] : [ { message: 'I will start.' } ] ),
				rewards: null,
				workspace: null,
				result: {}
			};
		}

		async function evaluate( task, skill ) {
			return evaluateChecks( { suite, agentTrajectory: CLAUDE_CODE_TRAJECTORY, trial: makeTriggerTrial( task, skill ), judge: null } );
		}

		it( 'should pass when the expected skill fires, and fail when another skill or none fires', async () => {
			expect( ( await evaluate( 'trigger-explicit-blog', 'ckeditor' ) )[ 'ckeditor-fired' ] ).to.include( { passed: 1 } );
			expect( ( await evaluate( 'trigger-explicit-blog', 'ckeditor-update' ) )[ 'ckeditor-fired' ] ).to.include( { passed: 0 } );
			expect( ( await evaluate( 'trigger-explicit-blog', null ) )[ 'ckeditor-fired' ] ).to.include( { passed: 0 } );
			expect( ( await evaluate( 'trigger-route-bundle', 'ckeditor:ckeditor-bundle' ) )[ 'bundle-fired' ] ).to.include( { passed: 1 } );
			expect( ( await evaluate( 'trigger-route-bundle', 'ckeditor' ) )[ 'bundle-fired' ] ).to.include( { passed: 0 } );
			expect( ( await evaluate( 'trigger-route-update', 'ckeditor-update' ) )[ 'update-fired' ] ).to.include( { passed: 1 } );
			expect( ( await evaluate( 'trigger-route-update', null ) )[ 'update-fired' ] ).to.include( { passed: 0 } );
		} );

		it( 'should pass a negative prompt only when no CKEditor skill fires', async () => {
			expect( ( await evaluate( 'trigger-negative-ckeditor4', null ) )[ 'no-ckeditor-skill' ] ).to.include( { passed: 1 } );
			expect( ( await evaluate( 'trigger-negative-ckeditor4', 'ckeditor' ) )[ 'no-ckeditor-skill' ] ).to.include( { passed: 0 } );
			expect( ( await evaluate( 'trigger-negative-custom-plugin', 'ckeditor:ckeditor-update' ) )[ 'no-ckeditor-skill' ] ).to.include( { passed: 0 } );
		} );

		it( 'should give each trigger task only its own check', async () => {
			expect( Object.keys( await evaluate( 'trigger-implicit-wysiwyg', 'ckeditor' ) ) ).to.deep.equal( [ 'ckeditor-fired' ] );
		} );
	} );
} );
