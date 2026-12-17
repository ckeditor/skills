/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import upath from 'upath';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checksFor, hashSuiteFiles, loadSuite, makeBaselineKey } from '../../../evals/scripts/lib/suite.js';

describe( 'evals/scripts/lib/suite', () => {
	let tempDir;

	beforeEach( async () => {
		tempDir = await fs.mkdtemp( upath.join( os.tmpdir(), 'evals-suite-' ) );
	} );

	afterEach( async () => {
		await fs.rm( tempDir, { recursive: true, force: true } );
	} );

	async function writeFiles( files ) {
		for ( const [ path, content ] of Object.entries( files ) ) {
			await fs.mkdir( upath.dirname( upath.join( tempDir, path ) ), { recursive: true } );
			await fs.writeFile( upath.join( tempDir, path ), content );
		}
	}

	describe( 'loadSuite()', () => {
		it( 'should load the suite of the repository', async () => {
			const suite = await loadSuite();

			expect( suite.defaultAgent ).to.equal( 'claude-code' );
			expect( suite.agents.codex.groups ).to.deep.equal( [ 'trigger' ] );
			expect( suite.agents[ 'claude-code' ].turnLimitError.type ).to.equal( 'NonZeroAgentExitCodeError' );
			expect( suite.groups.trigger.stopAtTurnLimit ).to.equal( true );
			expect( suite.groups.s1.stopAtTurnLimit ).to.equal( undefined );
			expect( suite.groupOfTask.get( 's1-react-blog' ) ).to.equal( 's1' );
			expect( suite.checks[ 'judge-setup' ].rubricText ).to.contain( 'PASS' );
			expect( suite.alpha ).to.equal( 0.05 );
		} );

		it( 'should list each problem of a suite that is not valid', async () => {
			await writeFiles( {
				'tasks/a/task.toml': '',
				'suite.yaml': [
					'runs: 0',
					'concurrency: 2',
					'agents:',
					'  x:',
					'    groups: [ g, missing-group ]',
					'    turnLimitError: { type: NonZeroAgentExitCodeError }',
					'    harbor: { name: claude-code, model: m }',
					'    trajectory: { skillCall: { tools: [ Skill ], argumentsPattern: "{skill}" } }',
					'groups:',
					'  g: { tasks: [ a, missing ], arms: [ skill, baseline ], stopAtTurnLimit: yes-please }',
					'checks:',
					'  c1: { type: other, direction: lower, role: alarm, kind: skill-call, skill: s, expect: called, tasks: [ a ] }',
					'  c2: { type: metric, direction: higher, role: alarm, kind: metric, metric: turns, tasks: [ a ] }',
					'  c3: { type: pass-fail, direction: lower, role: signal, kind: judge, rubric: none.md, input: final-message, tasks: [ b ] }',
					'  c4: { type: pass-fail, direction: lower, role: signal, kind: docs-fetches, origins: [ "https://a.b/docs" ], pathPattern: "^/", tasks: [ a ] }',
					'  c5: { type: pass-fail, direction: lower, role: signal, kind: docs-fetches, origins: [ "https://a.b" ], tasks: [ a ] }'
				].join( '\n' )
			} );

			const error = await loadSuite( { cwd: tempDir } ).catch( error => error );

			expect( error.message ).to.contain( '`runs` must be a positive integer.' );
			expect( error.message ).to.contain( 'The agent "x" lists the group "missing-group", which does not exist.' );
			expect( error.message ).to.contain( 'The `turnLimitError` of the agent "x" needs `type` and `pattern`.' );
			expect( error.message ).to.contain( 'The group "g" has a `stopAtTurnLimit` that is not `true` or `false`.' );
			expect( error.message ).to.contain( 'The group "g" lists the arm "baseline".' );
			expect( error.message ).to.contain( 'The group "g" lists the task "missing", but `tasks/missing/` does not exist.' );
			expect( error.message ).to.contain( 'The check "c1" has the type "other".' );
			expect( error.message ).to.contain( 'The check "c2" is a metric. A metric can only be a signal' );
			expect( error.message ).to.contain( 'The check "c3" lists the task "b", which is in no group.' );
			expect( error.message ).to.contain( 'The check "c3" uses the rubric "none.md", which does not exist.' );
			expect( error.message ).to.contain( 'The check "c4" needs `origins` as a list of origins without a path' );
			expect( error.message ).to.contain( 'The check "c5" needs the parameter `pathPattern`.' );
		} );
	} );

	describe( 'checksFor()', () => {
		it( 'should return the checks of a task in an arm', async () => {
			const suite = await loadSuite();
			const ids = arm => checksFor( suite, 's1-react-blog', arm ).map( check => check.id );

			expect( ids( 'skill' ) ).to.include( 'skill-fired' ).and.include( 'mount' );
			expect( ids( 'no-skill' ) ).to.not.include( 'skill-fired' );
			expect( ids( 'no-skill' ) ).to.include( 'mount' );
		} );
	} );

	describe( 'hashSuiteFiles()', () => {
		it( 'should change only for the files that can change the results', async () => {
			await writeFiles( {
				'suite.yaml': 'runs: 1',
				'tasks/a/task.toml': 'a',
				'scripts/checks/index.js': 'a',
				'scripts/lib/report.js': 'a',
				'README.md': 'a'
			} );

			const hash = await hashSuiteFiles( { cwd: tempDir } );

			await writeFiles( { 'scripts/lib/report.js': 'b', 'README.md': 'b' } );
			expect( await hashSuiteFiles( { cwd: tempDir } ) ).to.equal( hash );

			await writeFiles( { 'scripts/checks/index.js': 'b' } );
			expect( await hashSuiteFiles( { cwd: tempDir } ) ).to.not.equal( hash );
		} );
	} );

	describe( 'makeBaselineKey()', () => {
		it( 'should change with the suite, the agent, and the version of Harbor', () => {
			const base = { suiteHash: 'a', agent: 'claude-code', harborVersion: '0.28.0' };
			const key = makeBaselineKey( base );

			expect( makeBaselineKey( { ...base } ) ).to.equal( key );
			expect( makeBaselineKey( { ...base, suiteHash: 'b' } ) ).to.not.equal( key );
			expect( makeBaselineKey( { ...base, agent: 'codex' } ) ).to.not.equal( key );
			expect( makeBaselineKey( { ...base, harborVersion: '0.29.0' } ) ).to.not.equal( key );
		} );
	} );
} );
