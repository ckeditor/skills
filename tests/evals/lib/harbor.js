/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeJobConfig, openNetwork, readTaskStarters, readTrials } from '../../../evals/scripts/lib/harbor.js';

describe( 'evals/scripts/lib/harbor', () => {
	describe( 'openNetwork()', () => {
		it( 'should replace each allowlist with the public network', () => {
			const config = [
				'[agent]',
				'network_mode = "allowlist"',
				'allowed_hosts = ["ckeditor.com", "registry.npmjs.org"]',
				'',
				'[verifier.environment]',
				'network_mode = "allowlist"',
				'allowed_hosts = ["registry.npmjs.org"]',
				''
			].join( '\n' );

			expect( openNetwork( config ) ).to.equal( '[agent]\nnetwork_mode = "public"\n\n[verifier.environment]\nnetwork_mode = "public"\n' );
		} );
	} );

	describe( 'readTaskStarters()', () => {
		it( 'should read the starter of each task of the suite', async () => {
			const starters = await readTaskStarters( [ 's1-react-blog', 'trigger-route-update' ] );

			expect( starters.get( 's1-react-blog' ) ).to.equal( 's1-react-blog-cms' );
			expect( starters.get( 'trigger-route-update' ) ).to.equal( 'b1-react-vite-ts-articles' );
		} );
	} );

	describe( 'makeJobConfig()', () => {
		it( 'should make one agent entry for each arm, with the skills of the arm', () => {
			const config = makeJobConfig( {
				name: 's1',
				jobsDir: '/out/jobs',
				taskDirs: [ '/out/tasks/s1-react-blog' ],
				agent: { harbor: { name: 'claude-code', model: 'anthropic/claude-opus-5-5', kwargs: { version: '2.1.346' } } },
				agentKwargs: { max_turns: 150 },
				arms: [ { arm: 'skill', skillsDir: '/out/arms/skill/skills' }, { arm: 'no-skill', skillsDir: null } ],
				runs: 10,
				concurrency: 8,
				verify: true
			} );

			expect( config ).to.include( { job_name: 's1', jobs_dir: '/out/jobs', n_samples: 10, n_concurrent_trials: 8 } );
			expect( config.verifier ).to.deep.equal( { disable: false } );
			expect( config.tasks ).to.deep.equal( [ { path: '/out/tasks/s1-react-blog' } ] );
			expect( config.agents ).to.deep.equal( [
				{
					name: 'claude-code',
					model_name: 'anthropic/claude-opus-5-5',
					kwargs: { version: '2.1.346', max_turns: 150 },
					skills: [ '/out/arms/skill/skills' ]
				},
				{
					name: 'claude-code',
					model_name: 'anthropic/claude-opus-5-5',
					kwargs: { version: '2.1.346', max_turns: 150 },
					skills: []
				}
			] );
		} );
	} );

	describe( 'readTrials()', () => {
		let tempDir;

		beforeEach( async () => {
			tempDir = await fs.mkdtemp( upath.join( os.tmpdir(), 'evals-harbor-' ) );
		} );

		afterEach( async () => {
			await fs.rm( tempDir, { recursive: true, force: true } );
		} );

		async function writeTrial( name, result ) {
			await fs.mkdir( upath.join( tempDir, name, 'agent' ), { recursive: true } );
			await fs.writeFile( upath.join( tempDir, name, 'result.json' ), JSON.stringify( result ) );
		}

		it( 'should give each trial its arm and tell whether its result is valid', async () => {
			const arms = [ { arm: 'skill', skillsDir: '/out/arms/skill/skills' }, { arm: 'no-skill', skillsDir: null } ];

			await writeTrial( 's1__a', {
				task_name: 's1', started_at: '2026-12-14T10:00:00Z', config: { agent: { skills: [ '/out/arms/skill/skills' ] } },
				verifier_result: { rewards: { build: 1, mount: 1 } }, reward_valid: true
			} );
			await writeTrial( 's1__b', {
				task_name: 's1', started_at: '2026-12-14T10:01:00Z', config: { agent: { skills: [] } },
				verifier_result: null, reward_valid: false,
				exception_info: { exception_type: 'ApiRateLimitError', exception_message: 'Too many requests.\nDetails.', policy: { has_valid_reward: false } }
			} );

			const trials = await readTrials( { jobDir: tempDir, arms, verify: true } );

			expect( trials.map( trial => [ trial.name, trial.arm, trial.valid, trial.problem ] ) ).to.deep.equal( [
				[ 's1__a', 'skill', true, null ],
				[ 's1__b', 'no-skill', false, 'ApiRateLimitError: Too many requests.' ]
			] );
			expect( trials[ 0 ].rewards ).to.deep.equal( { build: 1, mount: 1 } );
		} );

		// The error of Claude Code at its turn limit, as `suite.yaml` declares it, and a real message of Harbor.
		const turnLimitError = { type: 'NonZeroAgentExitCodeError', pattern: '"subtype":"error_max_turns"', log: 'agent/claude-code.txt' };
		const turnLimitMessage = 'Command failed (exit 1): claude --max-turns 5 ... {"is_error":true,"num_turns":6,"subtype":"error_max_turns",' +
			'"errors":["Reached maximum number of turns (5)"],"type":"result"}';

		async function readOne( exception, { verify = false, stopAtTurnLimit = true, rewards = null } = {} ) {
			await writeTrial( 't__a', {
				task_name: 't', config: { agent: { skills: [ '/s' ] } },
				verifier_result: rewards ? { rewards } : null,
				// Harbor grades these runs and calls their reward valid, but the evals do not.
				exception_info: exception ? { ...exception, policy: { has_valid_reward: true } } : null
			} );

			const [ trial ] = await readTrials( { jobDir: tempDir, arms: [ { arm: 'skill', skillsDir: '/s' } ], verify, stopAtTurnLimit, turnLimitError } );

			return trial;
		}

		it( 'should count a run that stops at the turn limit as valid in a group that stops at the turn limit on purpose', async () => {
			expect( ( await readOne( { exception_type: 'NonZeroAgentExitCodeError', exception_message: turnLimitMessage } ) ).valid ).to.equal( true );
		} );

		it( 'should find the turn limit in the log of the agent when the message of the error does not have it', async () => {
			const exception = { exception_type: 'NonZeroAgentExitCodeError', exception_message: 'Command failed (exit 1): ... {"written_at":"x"}' };

			expect( ( await readOne( exception ) ).valid ).to.equal( false );

			await fs.writeFile( upath.join( tempDir, 't__a', 'agent', 'claude-code.txt' ), '{"type":"result","subtype":"error_max_turns","num_turns":6}\n' );

			const [ trial ] = await readTrials( {
				jobDir: tempDir, arms: [ { arm: 'skill', skillsDir: '/s' } ], verify: false, stopAtTurnLimit: true, turnLimitError
			} );

			expect( trial.valid ).to.equal( true );
		} );

		it( 'should not count a run that stops at the turn limit as valid in another group', async () => {
			const trial = await readOne( { exception_type: 'NonZeroAgentExitCodeError', exception_message: turnLimitMessage }, { stopAtTurnLimit: false } );

			expect( trial.valid ).to.equal( false );
			expect( trial.problem ).to.match( /^NonZeroAgentExitCodeError: Command failed/ );
		} );

		it( 'should not count a run that timed out as valid, also when the verifier gave rewards', async () => {
			const exception = { exception_type: 'AgentTimeoutError', exception_message: 'Agent execution timed out after 300 seconds' };

			expect( ( await readOne( exception ) ).valid ).to.equal( false );

			const verified = await readOne( exception, { verify: true, rewards: { build: 1, mount: 1 } } );

			expect( verified.valid ).to.equal( false );
			expect( verified.problem ).to.equal( 'AgentTimeoutError: Agent execution timed out after 300 seconds' );
		} );

		it( 'should not count another failure of the agent or an exhausted limit as valid', async () => {
			expect( ( await readOne( { exception_type: 'NonZeroAgentExitCodeError', exception_message: 'Command failed (exit 1): crash' } ) ).valid )
				.to.equal( false );
			expect( ( await readOne( { exception_type: 'ContextWindowExceededError', exception_message: 'Context window exceeded' } ) ).valid )
				.to.equal( false );
		} );

		it( 'should count a run without an error as valid', async () => {
			expect( ( await readOne( null ) ).valid ).to.equal( true );
			expect( ( await readOne( null, { verify: true } ) ).valid ).to.equal( false );
			expect( ( await readOne( null, { verify: true, rewards: { build: 0, mount: 0 } } ) ).valid ).to.equal( true );
		} );
	} );
} );
