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

	it( 'should count the docs fetches of WebFetch and of shell commands, and list the failed URLs', () => {
		const docsSuite = {
			alpha: 0.05,
			checks: {
				'docs-fetch-ok': { description: 'A docs fetch returned the page.', type: 'pass-fail', direction: 'lower', role: 'signal', kind: 'docs-fetches', tasks: [ 's1' ] }
			}
		};
		const events = [
			{ url: 'https://ckeditor.com/docs/a.md', status: 200, ok: true, tool: 'web-fetch' },
			{ url: 'https://ckeditor.com/docs/b.md', status: 200, ok: true, tool: 'shell' },
			{ url: 'https://ckeditor.com/docs/moved.md', status: 301, ok: false, tool: 'shell' }
		];
		const trials = [
			{ name: 's1__a', arm: 'skill', task: 's1', valid: true, dir: 'a', outcomes: { 'docs-fetch-ok': { passed: 2, total: 3, events } } },
			{ name: 's1__b', arm: 'skill', task: 's1', valid: true, dir: 'b', outcomes: { 'docs-fetch-ok': { passed: 0, total: 0, events: [] } } }
		];
		const columns = { candidate: { label: 'Candidate', description: 'the skills of `abc`', trials }, previous: null, noSkill: null };
		const rows = compareChecks( { suite: docsSuite, tasks: [ 's1' ], columns } );
		const summary = {
			id: 'x', createdAt: '2026-12-14T10:00:00Z', commit: 'abcdef1234', branch: 'master', key: 'k', network: 'allowlist', alarms: true,
			agent: { name: 'claude-code', harbor: { name: 'claude-code', model: 'anthropic/claude-opus-5-5', kwargs: {} } },
			harborVersion: '0.28.0', judge: { ran: false }, images: {}, trials
		};
		const report = buildReport( {
			suite: docsSuite, summary, columns, rows, verdict: decide( { rows, incomplete: [], alarms: true } ), history: [], linkTrial: trial => trial.dir
		} );

		expect( renderMarkdown( report ) ).to.contain( '| s1 | Candidate | 1/2 | 3 (1 WebFetch, 2 shell) | 2 (67%) | `https://ckeditor.com/docs/moved.md` (301) |' );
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
