/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { describe, expect, it } from 'vitest';
import { aggregate, compareChecks, decide, findIncomplete } from '../../../evals/scripts/lib/compare.js';

const SUITE = {
	alpha: 0.05,
	checks: {
		'mount': { type: 'pass-fail', direction: 'lower', role: 'alarm', kind: 'verifier-reward', tasks: [ 's1' ] },
		'judge': { type: 'pass-fail', direction: 'lower', role: 'signal', kind: 'judge', tasks: [ 's1' ] },
		'skill-fired': { type: 'pass-fail', direction: 'lower', role: 'signal', kind: 'skill-call', tasks: [ 's1' ], arms: [ 'skill', 'baseline' ] },
		'turns': { type: 'metric', direction: 'higher', role: 'signal', kind: 'metric', tasks: [ 's1' ] }
	}
};

function makeTrials( arm, passes, { runs = 10, turns = 20, extra = {} } = {} ) {
	return Array.from( { length: runs }, ( _, index ) => ( {
		name: `s1__${ arm }${ index }`,
		arm,
		task: 's1',
		valid: true,
		outcomes: {
			'mount': { passed: index < passes ? 1 : 0, total: 1 },
			'judge': { passed: index < passes ? 1 : 0, total: 1 },
			'turns': { value: turns + index },
			...( arm === 'no-skill' ? {} : { 'skill-fired': { passed: 1, total: 1 } } ),
			...extra
		}
	} ) );
}

function row( rows, check ) {
	return rows.find( item => item.check.id === check );
}

describe( 'evals/scripts/lib/compare', () => {
	describe( 'aggregate()', () => {
		it( 'should add up the valid runs with a Wilson interval', () => {
			const trials = makeTrials( 'skill', 9 );

			trials.push( { ...trials[ 0 ], valid: false, outcomes: { mount: { passed: 0, total: 1 } } } );

			const cell = aggregate( trials, 's1', { id: 'mount', type: 'pass-fail' } );

			expect( cell ).to.include( { runs: 10, passed: 9, total: 10, errors: 0 } );
			expect( cell.interval[ 0 ] ).to.be.below( 0.9 );
		} );

		it( 'should count the errors apart and ignore the skipped checks', () => {
			const trials = makeTrials( 'skill', 10, { runs: 3 } );

			trials[ 0 ].outcomes.mount = { error: 'No reward.' };
			trials[ 1 ].outcomes.judge = { skipped: 'No judge.' };

			expect( aggregate( trials, 's1', { id: 'mount', type: 'pass-fail' } ) ).to.include( { runs: 2, errors: 1, passed: 2, total: 2 } );
			expect( aggregate( trials, 's1', { id: 'judge', type: 'pass-fail' } ) ).to.include( { runs: 2, passed: 2 } );
		} );

		it( 'should count the events and the runs with events', () => {
			const trials = makeTrials( 'skill', 10, { runs: 3 } );

			trials[ 0 ].outcomes.docs = { passed: 2, total: 3 };
			trials[ 1 ].outcomes.docs = { passed: 0, total: 0 };
			trials[ 2 ].outcomes.docs = { passed: 1, total: 1 };

			expect( aggregate( trials, 's1', { id: 'docs', type: 'pass-fail' } ) ).to.include( { runs: 3, runsWithEvents: 2, passed: 3, total: 4 } );
		} );

		it( 'should give the median of a metric', () => {
			expect( aggregate( makeTrials( 'skill', 10, { runs: 3 } ), 's1', { id: 'turns', type: 'metric' } ) ).to.include( { median: 21 } );
		} );

		it( 'should return null when no run has the check', () => {
			expect( aggregate( makeTrials( 'skill', 10 ), 's1', { id: 'other', type: 'pass-fail' } ) ).to.equal( null );
		} );
	} );

	describe( 'compareChecks() and decide()', () => {
		function compare( candidatePasses, previousPasses, noSkillPasses ) {
			const columns = {
				candidate: { label: 'Candidate', trials: makeTrials( 'skill', candidatePasses ) },
				previous: previousPasses === null ? null : { label: 'Previous', trials: makeTrials( 'skill', previousPasses ) },
				noSkill: noSkillPasses === null ? null : { label: 'Without skill', trials: makeTrials( 'no-skill', noSkillPasses ) }
			};

			return compareChecks( { suite: SUITE, tasks: [ 's1' ], columns } );
		}

		it( 'should fail the job when an alarm check drops significantly against the previous run', () => {
			const rows = compare( 6, 10, null );
			const verdict = decide( { rows, incomplete: [], alarms: true } );

			expect( row( rows, 'mount' ).comparisons.previous.p ).to.be.closeTo( 0.043, 0.0005 );
			expect( verdict.failed ).to.equal( true );
			expect( verdict.regressions.map( item => item.check.id ) ).to.deep.equal( [ 'mount' ] );
		} );

		it( 'should fail the job when an alarm check drops significantly against the arm without skills', () => {
			const verdict = decide( { rows: compare( 6, null, 10 ), incomplete: [], alarms: true } );

			expect( verdict.regressions.map( item => item.check.id ) ).to.deep.equal( [ 'mount' ] );
		} );

		it( 'should not fail the job for a drop that is not significant', () => {
			expect( decide( { rows: compare( 7, 10, 10 ), incomplete: [], alarms: true } ).failed ).to.equal( false );
		} );

		it( 'should not fail the job when a signal check drops', () => {
			const rows = compare( 10, 10, 10 );

			row( rows, 'judge' ).comparisons.previous = { p: 0.001, regression: true };

			expect( decide( { rows, incomplete: [], alarms: true } ).failed ).to.equal( false );
		} );

		it( 'should not fail the job for a higher pass rate', () => {
			expect( decide( { rows: compare( 10, 4, 4 ), incomplete: [], alarms: true } ).failed ).to.equal( false );
		} );

		it( 'should not test metrics', () => {
			expect( row( compare( 10, 10, 10 ), 'turns' ).comparisons ).to.deep.equal( { previous: null, noSkill: null } );
		} );

		it( 'should not compare a check that does not count in the arm without skills', () => {
			const skillFired = row( compare( 10, 10, 10 ), 'skill-fired' );

			expect( skillFired.cells.noSkill ).to.equal( null );
			expect( skillFired.comparisons.noSkill ).to.equal( null );
			expect( skillFired.comparisons.previous ).to.not.equal( null );
		} );

		it( 'should not fail the job for the regressions of an agent without alarms', () => {
			expect( decide( { rows: compare( 0, 10, 10 ), incomplete: [], alarms: false } ).failed ).to.equal( false );
		} );

		it( 'should fail the job when the batch is incomplete', () => {
			expect( decide( { rows: compare( 10, 10, 10 ), incomplete: [ 'A run is missing.' ], alarms: true } ).failed ).to.equal( true );
		} );
	} );

	describe( 'findIncomplete()', () => {
		it( 'should report nothing for a complete batch', () => {
			expect( findIncomplete( { trials: makeTrials( 'skill', 10 ), expected: [ { arm: 'skill', task: 's1', runs: 10 } ] } ) ).to.deep.equal( [] );
		} );

		it( 'should report missing runs, runs without a valid result, and checks that could not run', () => {
			const trials = makeTrials( 'skill', 10, { runs: 9 } );

			trials[ 0 ].valid = false;
			trials[ 0 ].problem = 'ApiRateLimitError: Too many requests.';
			trials[ 1 ].outcomes.judge = { error: 'The judge refused to vote.' };

			expect( findIncomplete( { trials, expected: [ { arm: 'skill', task: 's1', runs: 10 } ] } ) ).to.deep.equal( [
				's1 (skill): 8 of 10 runs have a valid result.',
				's1 (skill), s1__skill0: ApiRateLimitError: Too many requests.',
				's1 (skill), s1__skill1: the check "judge" could not run: The judge refused to vote.'
			] );
		} );
	} );
} );
