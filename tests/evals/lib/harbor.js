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

		it( 'should count a run without a verifier as valid when its error still gives a valid result', async () => {
			await writeTrial( 't__a', {
				task_name: 't', config: { agent: { skills: [ '/s' ] } },
				exception_info: { exception_type: 'NonZeroAgentExitCodeError', exception_message: 'Max turns.', policy: { has_valid_reward: true } }
			} );

			const [ trial ] = await readTrials( { jobDir: tempDir, arms: [ { arm: 'skill', skillsDir: '/s' } ], verify: false } );

			expect( trial.valid ).to.equal( true );
		} );
	} );
} );
