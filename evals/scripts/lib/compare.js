/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { checksFor } from './suite.js';
import { fisherLower, median, wilson } from './stats.js';

/**
 * Adds up the outcomes of one check of one task in a set of runs. Only the valid runs count. A run whose check could
 * not run counts in `errors`, and a skipped check (a judge without an API key) counts nowhere.
 *
 * @param {Array<object>} trials
 * @param {string} task
 * @param {object} check With its `id`.
 * @returns {object|null} `null` when no run has an outcome of the check.
 */
export function aggregate( trials, task, check ) {
	const outcomes = trials
		.filter( trial => trial.valid && trial.task === task )
		.map( trial => trial.outcomes?.[ check.id ] )
		.filter( outcome => outcome && !outcome.skipped );

	if ( !outcomes.length ) {
		return null;
	}

	const errors = outcomes.filter( outcome => outcome.error ).length;
	const counted = outcomes.filter( outcome => !outcome.error );

	if ( check.type === 'metric' ) {
		const values = counted.map( outcome => outcome.value );

		return { runs: counted.length, errors, values, median: median( values ) };
	}

	const passed = counted.reduce( ( sum, outcome ) => sum + outcome.passed, 0 );
	const total = counted.reduce( ( sum, outcome ) => sum + outcome.total, 0 );

	return {
		runs: counted.length,
		// The runs with at least one event, for checks that count events (for example docs fetches).
		runsWithEvents: counted.filter( outcome => outcome.total > 0 ).length,
		errors,
		passed,
		total,
		interval: wilson( passed, total )
	};
}

/**
 * Compares the candidate with the baseline columns, check by check. Only pass/fail checks get a one-sided Fisher test,
 * in the direction that the check declares. Metrics are only reported.
 *
 * @param {object} options
 * @param {object} options.suite
 * @param {Array<string>} options.tasks
 * @param {object} options.columns `{ candidate, previous, noSkill }`, each `{ label, trials }` or `null`.
 * @returns {Array<object>} One row for each task and check.
 */
export function compareChecks( { suite, tasks, columns } ) {
	const rows = [];

	for ( const task of tasks ) {
		for ( const check of checksFor( suite, task, 'skill' ) ) {
			const cells = {};

			for ( const [ name, column ] of Object.entries( columns ) ) {
				cells[ name ] = column ? aggregate( column.trials, task, check ) : null;
			}

			const comparisons = {};

			for ( const baseline of [ 'previous', 'noSkill' ] ) {
				comparisons[ baseline ] = compareCells( check, cells.candidate, cells[ baseline ], suite.alpha );
			}

			rows.push( { task, check, cells, comparisons } );
		}
	}

	return rows;
}

/**
 * Lists the reasons why a batch is incomplete: missing runs, runs without a valid result, and checks that could not run.
 *
 * @param {object} options
 * @param {Array<object>} options.trials The runs of this batch.
 * @param {Array<{arm: string, task: string, runs: number}>} options.expected The runs that this batch started.
 * @returns {Array<string>}
 */
export function findIncomplete( { trials, expected } ) {
	const problems = [];

	for ( const { arm, task, runs } of expected ) {
		const runsOfTask = trials.filter( trial => trial.arm === arm && trial.task === task );
		const valid = runsOfTask.filter( trial => trial.valid );

		if ( valid.length < runs ) {
			problems.push( `${ task } (${ arm }): ${ valid.length } of ${ runs } runs have a valid result.` );
		}

		for ( const trial of runsOfTask.filter( trial => !trial.valid ) ) {
			problems.push( `${ task } (${ arm }), ${ trial.name }: ${ trial.problem }` );
		}

		for ( const trial of valid ) {
			for ( const [ check, outcome ] of Object.entries( trial.outcomes ?? {} ) ) {
				if ( outcome.error ) {
					problems.push( `${ task } (${ arm }), ${ trial.name }: the check "${ check }" could not run: ${ outcome.error }` );
				}
			}
		}
	}

	return problems;
}

/**
 * Decides if the job fails: an alarm check dropped significantly against a baseline, or the batch is incomplete.
 *
 * @param {object} options
 * @param {Array<object>} options.rows From `compareChecks()`.
 * @param {Array<string>} options.incomplete From `findIncomplete()`.
 * @param {boolean} options.alarms Whether alarm checks can fail the job. Only the default agent has alarms.
 * @returns {{failed: boolean, regressions: Array<object>, incomplete: Array<string>}}
 */
export function decide( { rows, incomplete, alarms } ) {
	const regressions = alarms ?
		rows.filter( row => row.check.role === 'alarm' && Object.values( row.comparisons ).some( comparison => comparison?.regression ) ) :
		[];

	return { failed: regressions.length > 0 || incomplete.length > 0, regressions, incomplete };
}

function compareCells( check, candidate, baseline, alpha ) {
	if ( check.type !== 'pass-fail' || !candidate?.total || !baseline?.total ) {
		return null;
	}

	const p = check.direction === 'lower' ?
		fisherLower( candidate.passed, candidate.total, baseline.passed, baseline.total ) :
		fisherLower( baseline.passed, baseline.total, candidate.passed, candidate.total );

	return { p, regression: p < alpha };
}
