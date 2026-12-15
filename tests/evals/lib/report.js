/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { describe, expect, it } from 'vitest';
import { compareChecks, decide } from '../../../evals/scripts/lib/compare.js';
import { buildReport, renderHtml, renderMarkdown } from '../../../evals/scripts/lib/report.js';

describe( 'evals/scripts/lib/report', () => {
	const suite = {
		alpha: 0.05,
		checks: {
			mount: { description: 'The editor mounts.', type: 'pass-fail', direction: 'lower', role: 'alarm', kind: 'verifier-reward', tasks: [ 's1' ] },
			turns: { description: 'The steps.', type: 'metric', direction: 'higher', role: 'signal', kind: 'metric', tasks: [ 's1' ] }
		}
	};

	function makeTrials( arm, passes ) {
		return Array.from( { length: 10 }, ( _, index ) => ( {
			name: `s1__${ arm }${ index }`,
			arm,
			task: 's1',
			valid: true,
			dir: `jobs/s1/s1__${ arm }${ index }`,
			outcomes: { mount: { passed: index < passes ? 1 : 0, total: 1 }, turns: { value: 20 } }
		} ) );
	}

	function makeReport( candidatePasses ) {
		const columns = {
			candidate: { label: 'Candidate', description: 'the skills of `abc`', trials: makeTrials( 'skill', candidatePasses ) },
			previous: { label: 'Previous', description: 'the skills of `def`', trials: makeTrials( 'baseline', 10 ) },
			noSkill: null
		};
		const rows = compareChecks( { suite, tasks: [ 's1' ], columns } );
		const verdict = decide( { rows, incomplete: [], alarms: true } );
		const summary = {
			id: 'x',
			createdAt: '2026-12-14T10:00:00Z',
			commit: 'abcdef1234',
			branch: 'master',
			key: 'k',
			network: 'allowlist',
			alarms: true,
			agent: { name: 'claude-code', harbor: { name: 'claude-code', model: 'anthropic/claude-opus-5-5', kwargs: { version: '2.1.346' } } },
			harborVersion: '0.28.0',
			judge: { ran: false },
			images: {},
			trials: [ ...columns.candidate.trials, ...columns.previous.trials ]
		};

		return buildReport( { suite, summary, columns, rows, verdict, history: [], linkTrial: trial => trial.dir } );
	}

	it( 'should name the alarm checks that dropped significantly', () => {
		const markdown = renderMarkdown( makeReport( 5 ) );

		expect( markdown ).to.contain( '# Skill evals: FAILED' );
		expect( markdown ).to.contain( '- s1: `mount` (vs previous: 5/10 [0.24, 0.76] against 10/10 [0.72, 1.00], p = 0.016)' );
		expect( markdown ).to.contain( '| s1 | `mount` | 5/10 [0.24, 0.76] | 10/10 [0.72, 1.00] | **p = 0.016** |\n' );
		expect( markdown ).to.not.contain( 'vs without skill' );
	} );

	it( 'should pass when no alarm check dropped', () => {
		const markdown = renderMarkdown( makeReport( 10 ) );

		expect( markdown ).to.contain( '# Skill evals: PASSED' );
		expect( markdown ).to.contain( '| s1 | `turns` | 20 | 20 |' );
		expect( markdown ).to.contain( '[s1__skill0](jobs/s1/s1__skill0)' );
	} );

	it( 'should escape the pipes of a table cell in Markdown', () => {
		const markdown = renderMarkdown( [ { type: 'table', header: [ 'A' ], rows: [ [ 'a | b' ] ] } ] );

		expect( markdown ).to.equal( '| A |\n|---|\n| a \\| b |\n' );
	} );

	it( 'should escape HTML and render code, bold text, and links', () => {
		const html = renderHtml( [ { type: 'paragraph', text: '<b> `x` **y** [z](runs/a)' } ], 'T' );

		expect( html ).to.contain( '<p>&lt;b&gt; <code>x</code> <strong>y</strong> <a href="runs/a">z</a></p>' );
		expect( html ).to.contain( '<title>T</title>' );
	} );
} );
