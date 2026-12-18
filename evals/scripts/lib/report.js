/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

import { aggregate } from './compare.js';
import { checksFor } from './suite.js';

// List prices in USD for one million tokens, only for the cost estimate of the judge in the report. A model that is not
// here gets no estimate.
const JUDGE_PRICES = {
	'claude-opus-5-5': { input: 4, output: 20 }
};

const COMPARISON_TITLES = { previous: 'previous', noSkill: 'without skill' };
const TREND_LENGTH = 10;

/**
 * Makes the blocks of the report. `renderMarkdown()` and `renderHtml()` turn them into text.
 *
 * @param {object} options
 * @param {object} options.suite
 * @param {object} options.summary The summary of this run.
 * @param {object} options.columns `{ candidate, previous, noSkill }`.
 * @param {Array<object>} options.rows From `compareChecks()`.
 * @param {object} options.verdict From `decide()`.
 * @param {Array<object>} options.history The recorded runs, the oldest first.
 * @param {function(object): string|null} [options.linkTrial] Returns a link to the folder of a run.
 * @returns {Array<object>}
 */
export function buildReport( { suite, summary, columns, rows, verdict, history, linkTrial = () => null } ) {
	const blocks = [];
	const columnNames = Object.keys( columns ).filter( name => columns[ name ] );

	blocks.push( { type: 'heading', level: 1, text: `Skill evals: ${ verdict.failed ? 'FAILED' : 'PASSED' }` } );

	if ( !summary.alarms ) {
		blocks.push( { type: 'paragraph', text: `The agent \`${ summary.agent.name }\` is not the default agent, so its checks are information only.` } );
	}

	if ( verdict.regressions.length ) {
		blocks.push( { type: 'paragraph', text: '**Alarm checks with a significant drop:**' } );
		blocks.push( { type: 'list', items: verdict.regressions.map( row => `${ row.task }: \`${ row.check.id }\` (${ describeComparisons( row ) })` ) } );
	}

	if ( verdict.incomplete.length ) {
		blocks.push( { type: 'paragraph', text: `**The batch is incomplete** (${ verdict.incomplete.length } problems). The list is under "Incomplete runs".` } );
	}

	if ( !verdict.failed ) {
		blocks.push( { type: 'paragraph', text: 'No alarm check dropped significantly, and the batch is complete.' } );
	}

	blocks.push( { type: 'heading', level: 2, text: 'Run' } );
	blocks.push( { type: 'table', header: [ 'Item', 'Value' ], rows: describeRun( summary, columns ) } );

	const baselines = [ 'previous', 'noSkill' ].filter( name => columns[ name ] );

	for ( const role of [ 'alarm', 'signal' ] ) {
		const roleRows = rows.filter( row => row.check.role === role && row.check.type === 'pass-fail' );

		if ( !roleRows.length ) {
			continue;
		}

		blocks.push( { type: 'heading', level: 2, text: role === 'alarm' ? 'Alarm checks' : 'Signal checks' } );
		blocks.push( {
			type: 'table',
			header: [ 'Task', 'Check', ...columnNames.map( name => columns[ name ].label ), ...baselines.map( name => `vs ${ COMPARISON_TITLES[ name ] }` ) ],
			rows: roleRows.map( row => [
				row.task,
				`\`${ row.check.id }\``,
				...columnNames.map( name => formatPassFail( row.cells[ name ] ) ),
				...baselines.map( name => formatComparison( row.comparisons[ name ] ) )
			] )
		} );
	}

	blocks.push( {
		type: 'paragraph',
		text: '`x/n`: x of n passed, with the 95% Wilson interval of the pass rate. A check that counts events (for example ' +
			'docs fetches) counts each event, only in the runs that have events. `p`: the one-sided Fisher exact test in the ' +
			`direction that the check declares in \`suite.yaml\`. Under ${ suite.alpha } (bold), the drop is probably real. ` +
			'Only alarm checks fail the job.'
	} );

	const metricRows = rows.filter( row => row.check.type === 'metric' );

	if ( metricRows.length ) {
		blocks.push( { type: 'heading', level: 2, text: 'Metrics' } );
		blocks.push( {
			type: 'table',
			header: [ 'Task', 'Metric', ...columnNames.map( name => `${ columns[ name ].label } (median)` ) ],
			rows: metricRows.map( row => [ row.task, `\`${ row.check.id }\``, ...columnNames.map( name => formatMetric( row.cells[ name ] ) ) ] )
		} );
		blocks.push( { type: 'paragraph', text: 'Metrics are reported, not tested. A metric never fails the job.' } );
	}

	const docsBlocks = describeDocsFetches( suite, rows, columns, columnNames );

	blocks.push( ...docsBlocks );
	blocks.push( ...describeTrend( suite, summary, history ) );

	if ( verdict.incomplete.length ) {
		blocks.push( { type: 'heading', level: 2, text: 'Incomplete runs' } );
		blocks.push( { type: 'list', items: verdict.incomplete } );
	}

	blocks.push( { type: 'heading', level: 2, text: 'Checks' } );
	blocks.push( {
		type: 'table',
		header: [ 'Check', 'Role', 'What it examines' ],
		rows: Object.entries( suite.checks ).map( ( [ id, check ] ) => [ `\`${ id }\``, check.role, check.description ] )
	} );

	blocks.push( { type: 'heading', level: 2, text: 'Runs of this batch' } );
	blocks.push( {
		type: 'table',
		header: [ 'Arm', 'Task', 'Run', 'Result', 'Failed checks' ],
		rows: summary.trials.map( trial => {
			const link = linkTrial( trial );
			const failed = Object.entries( trial.outcomes ?? {} )
				.filter( ( [ , outcome ] ) => outcome.total === 1 && outcome.passed === 0 )
				.map( ( [ id ] ) => `\`${ id }\`` );

			return [
				trial.arm,
				trial.task,
				link ? `[${ trial.name }](${ link })` : trial.name,
				trial.valid ? 'valid' : `**not valid**: ${ trial.problem }`,
				failed.join( ', ' ) || '-'
			];
		} )
	} );

	return blocks;
}

/**
 * @param {Array<object>} blocks
 * @returns {string}
 */
export function renderMarkdown( blocks ) {
	return blocks.map( block => {
		switch ( block.type ) {
			case 'heading':
				return `${ '#'.repeat( block.level ) } ${ block.text }`;

			case 'paragraph':
				return block.text;

			case 'list':
				return block.items.map( item => `- ${ item }` ).join( '\n' );

			case 'table':
				return [
					`| ${ block.header.join( ' | ' ) } |`,
					`|${ block.header.map( () => '---|' ).join( '' ) }`,
					...block.rows.map( row => `| ${ row.map( cell => String( cell ).replaceAll( '|', '\\|' ).replaceAll( '\n', ' ' ) ).join( ' | ' ) } |` )
				].join( '\n' );
		}

		return '';
	} ).join( '\n\n' ) + '\n';
}

/**
 * @param {Array<object>} blocks
 * @param {string} title
 * @returns {string}
 */
export function renderHtml( blocks, title ) {
	const body = blocks.map( block => {
		switch ( block.type ) {
			case 'heading':
				return `<h${ block.level }>${ inline( block.text ) }</h${ block.level }>`;

			case 'paragraph':
				return `<p>${ inline( block.text ) }</p>`;

			case 'list':
				return `<ul>${ block.items.map( item => `<li>${ inline( item ) }</li>` ).join( '' ) }</ul>`;

			case 'table':
				return '<div class="table"><table>' +
					`<thead><tr>${ block.header.map( cell => `<th>${ inline( cell ) }</th>` ).join( '' ) }</tr></thead>` +
					`<tbody>${ block.rows.map( row => `<tr>${ row.map( cell => `<td>${ inline( String( cell ) ) }</td>` ).join( '' ) }</tr>` ).join( '' ) }</tbody>` +
					'</table></div>';
		}

		return '';
	} ).join( '\n' );

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${ escapeHtml( title ) }</title>
<style>
:root { color-scheme: light dark; --border: #d0d7de; --muted: #f6f8fa; }
@media (prefers-color-scheme: dark) { :root { --border: #3d444d; --muted: #151b23; } }
body { font: 14px/1.5 system-ui, sans-serif; margin: 24px auto; max-width: 1200px; padding: 0 16px; }
.table { overflow-x: auto; }
table { border-collapse: collapse; margin: 8px 0 16px; }
th, td { border: 1px solid var(--border); padding: 4px 8px; text-align: left; vertical-align: top; }
th { background: var(--muted); }
code { font: 12px ui-monospace, monospace; background: var(--muted); padding: 1px 4px; border-radius: 4px; }
</style>
</head>
<body>
${ body }
</body>
</html>
`;
}

function describeRun( summary, columns ) {
	const agent = summary.agent;
	const judge = summary.judge;
	const rows = [
		[ 'Commit', `\`${ summary.commit }\`${ summary.branch ? ` (${ summary.branch })` : '' }` ],
		[ 'Agent', `\`${ agent.name }\`: Harbor agent \`${ agent.harbor.name }\` ${ agent.harbor.kwargs?.version ?? '(no version)' }, model \`${ agent.harbor.model }\`` ],
		[ 'Harbor', summary.harborVersion ],
		[ 'Network', summary.network === 'open' ? '**open** (no allowlist, for local runs only)' : 'allowlist' ],
		[ 'Baseline key', `\`${ summary.key }\`` ]
	];

	for ( const [ name, column ] of Object.entries( columns ) ) {
		if ( column ) {
			rows.push( [ `Column "${ column.label }"`, column.description ] );
		}
	}

	if ( judge?.ran ) {
		const price = JUDGE_PRICES[ judge.model ];
		const cost = price ? ( judge.usage.inputTokens * price.input + judge.usage.outputTokens * price.output ) / 1e6 : null;

		rows.push( [ 'Judge', `\`${ judge.model }\`, effort ${ judge.effort }, ${ judge.votes } votes, ` +
			`${ judge.usage.requests } requests, ${ judge.usage.inputTokens } input and ${ judge.usage.outputTokens } output tokens` +
			( cost === null ? '' : `, about $${ cost.toFixed( 2 ) } at list price` ) ] );
	} else {
		rows.push( [ 'Judge', 'did not run' ] );
	}

	for ( const [ name, id ] of Object.entries( summary.images ?? {} ) ) {
		rows.push( [ `Image ${ name }`, `\`${ id }\`` ] );
	}

	return rows;
}

function describeDocsFetches( suite, rows, columns, columnNames ) {
	const docsRows = rows.filter( row => row.check.kind === 'docs-fetches' );

	if ( !docsRows.length ) {
		return [];
	}

	const blocks = [ { type: 'heading', level: 2, text: 'Docs fetches' } ];
	const tableRows = [];

	for ( const row of docsRows ) {
		for ( const name of columnNames ) {
			const trials = columns[ name ].trials.filter( trial => trial.valid && trial.task === row.task );
			const events = trials.flatMap( trial => trial.outcomes?.[ row.check.id ]?.events ?? [] );
			const failed = [ ...new Set( events.filter( event => !event.ok ).map( event => `\`${ event.url }\` (${ event.status ?? 'error' })` ) ) ];
			const throughShell = events.filter( event => event.tool === 'shell' ).length;
			const cell = row.cells[ name ];

			tableRows.push( [
				row.task,
				columns[ name ].label,
				cell ? `${ cell.runsWithEvents }/${ cell.runs }` : '-',
				cell ? `${ cell.total } (${ cell.total - throughShell } WebFetch, ${ throughShell } shell)` : '-',
				cell?.total ? `${ cell.passed } (${ Math.round( 100 * cell.passed / cell.total ) }%)` : '-',
				failed.slice( 0, 10 ).join( ', ' ) || '-'
			] );
		}
	}

	blocks.push( { type: 'table', header: [ 'Task', 'Column', 'Runs with fetches', 'Fetches', 'Successful', 'Failed URLs' ], rows: tableRows } );

	return blocks;
}

function describeTrend( suite, summary, history ) {
	const runs = [ ...history.filter( run => run.id !== summary.id ), ...( summary.recorded ? [ summary ] : [] ) ].slice( -TREND_LENGTH );

	if ( !runs.length ) {
		return [];
	}

	const keys = [];

	for ( const run of runs ) {
		for ( const task of new Set( run.trials.map( trial => trial.task ) ) ) {
			for ( const check of checksFor( suite, task, 'skill' ).filter( check => check.type === 'pass-fail' ) ) {
				const key = `${ task }\t${ check.id }`;

				if ( !keys.includes( key ) ) {
					keys.push( key );
				}
			}
		}
	}

	return [
		{ type: 'heading', level: 2, text: 'Trend of the recorded runs on master' },
		{
			type: 'paragraph',
			text: 'The pass rate of the skill arm in each recorded run, the oldest first. A † marks a run with a new baseline key: ' +
				'from it on, the runs compare only with each other.'
		},
		{
			type: 'table',
			header: [ 'Task', 'Check', ...runs.map( ( run, index ) => `${ run.createdAt.slice( 0, 10 ) } \`${ run.commit.slice( 0, 7 ) }\`` +
				( index > 0 && run.key !== runs[ index - 1 ].key ? ' †' : '' ) ) ],
			rows: keys.map( key => {
				const [ task, id ] = key.split( '\t' );
				const check = { id, ...suite.checks[ id ] };

				return [ task, `\`${ id }\``, ...runs.map( run => {
					const cell = aggregate( run.trials.filter( trial => trial.arm === 'skill' ), task, check );

					return cell?.total ? `${ cell.passed }/${ cell.total }` : '-';
				} ) ];
			} )
		}
	];
}

function describeComparisons( row ) {
	return Object.entries( row.comparisons )
		.filter( ( [ , comparison ] ) => comparison?.regression )
		.map( ( [ name, comparison ] ) => `vs ${ COMPARISON_TITLES[ name ] }: ` +
			`${ formatPassFail( row.cells.candidate ) } against ${ formatPassFail( row.cells[ name ] ) }, p = ${ comparison.p.toFixed( 3 ) }` )
		.join( '; ' );
}

function formatPassFail( cell ) {
	if ( !cell ) {
		return '-';
	}

	if ( !cell.total ) {
		return cell.errors ? `${ cell.errors } errors` : 'no events';
	}

	const interval = cell.interval && cell.total >= 3 ? ` [${ cell.interval[ 0 ].toFixed( 2 ) }, ${ cell.interval[ 1 ].toFixed( 2 ) }]` : '';
	const events = cell.total !== cell.runs ? ` (${ cell.runsWithEvents } runs)` : '';

	return `${ cell.passed }/${ cell.total }${ interval }${ events }`;
}

function formatComparison( comparison ) {
	if ( !comparison ) {
		return '-';
	}

	const text = `p = ${ comparison.p.toFixed( 3 ) }`;

	return comparison.regression ? `**${ text }**` : text;
}

function formatMetric( cell ) {
	if ( !cell?.values.length ) {
		return '-';
	}

	return Number.isInteger( cell.median ) ? String( cell.median ) : cell.median.toFixed( 1 );
}

function inline( text ) {
	return escapeHtml( text )
		.replace( /`([^`]+)`/g, '<code>$1</code>' )
		.replace( /\*\*([^*]+)\*\*/g, '<strong>$1</strong>' )
		.replace( /\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>' );
}

function escapeHtml( text ) {
	return String( text )
		.replaceAll( '&', '&amp;' )
		.replaceAll( '<', '&lt;' )
		.replaceAll( '>', '&gt;' )
		.replaceAll( '"', '&quot;' );
}
