#!/usr/bin/env node

/**
 * @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
 * For licensing, see LICENSE.md.
 */

/*

Usage:
pnpm evals [options]

Runs the eval suite of the skills in Harbor, grades the runs, compares them with the baselines, and writes the report.
The exit code is 1 when an alarm check of the default agent drops significantly against a baseline, or when the batch
is incomplete. See `evals/README.md`.

Options:
  --agent <name>       An agent from `suite.yaml`. Default: the first agent. Only the default agent has alarm checks.
  --groups <names>     The groups to run, separated by commas. Default: all groups.
  --tasks <names>      Only these tasks, separated by commas.
  --runs <n>           The runs of each task in each arm. Default: `runs` in `suite.yaml`.
  --concurrency <n>    The parallel runs. Default: `concurrency` in `suite.yaml`.
  --skills <ref>       The skills to evaluate: a Git ref, or `worktree` for the files in `skills/`. Default: worktree.
  --baseline <ref>     The skills of the baseline arm, when the history has no comparable run. Default: the commit of the
                       last recorded run, or else the parent commit on `master` and the merge base with `master` elsewhere.
  --history <dir>      The history folder. Without it, the batch runs its own baseline and the arm without skills.
  --record             Save the summary and the report of this batch in `runs/` of the history, as a baseline. Only
                       for batches with the default settings.
  --network <mode>     `allowlist` (default) or `open`. Use `open` on a Docker host that cannot enforce the allowlists
                       of the tasks, for example Docker Desktop on WSL.
  --no-judge           Skip the checks of the LLM judge.
  --env-file <file>    A `.env` file with the API keys, for Harbor and for the judge.
  --out <dir>          The output folder. Default: `evals/.out/<batch ID>`.

*/

import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import upath from 'upath';
import { evaluateChecks } from './checks/index.js';
import { createJudge, JUDGE_API_KEY_VARIABLES, JUDGE_SYSTEM_PROMPT } from './checks/judge.js';
import { createHttpProbe } from './checks/probe.js';
import { compareChecks, decide, findIncomplete } from './lib/compare.js';
import { loadEnvFile } from './lib/env.js';
import {
	buildImages,
	copyTasks,
	getHarborVersion,
	makeJobConfig,
	readTaskStarters,
	readTrials,
	runHarborJob
} from './lib/harbor.js';
import { writeBundle } from './lib/bundle.js';
import { findLatestRun, loadHistory, recordRun, SUMMARY_SCHEMA_VERSION } from './lib/history.js';
import { buildReport, renderHtml, renderMarkdown } from './lib/report.js';
import { readTaskSecrets, redactSecrets } from './lib/secrets.js';
import { exportSkills, git } from './lib/skills.js';
import { EVALS_DIRECTORY, hashSuiteFiles, loadSuite, makeBaselineKey } from './lib/suite.js';

const { values: options } = parseArgs( {
	options: {
		'agent': { type: 'string' },
		'groups': { type: 'string' },
		'tasks': { type: 'string' },
		'runs': { type: 'string' },
		'concurrency': { type: 'string' },
		'skills': { type: 'string', default: 'worktree' },
		'baseline': { type: 'string' },
		'history': { type: 'string' },
		'record': { type: 'boolean', default: false },
		'network': { type: 'string', default: 'allowlist' },
		'no-judge': { type: 'boolean', default: false },
		'env-file': { type: 'string' },
		'out': { type: 'string' }
	}
} );

try {
	process.exitCode = await main();
} catch ( error ) {
	console.error( error );
	process.exitCode = 2;
}

async function main() {
	const suite = await loadSuite();
	const agentName = options.agent ?? suite.defaultAgent;
	const agent = suite.agents[ agentName ];
	const isPartial = Boolean( options.groups || options.tasks || options.runs );

	if ( !agent ) {
		throw new Error( `The suite has no agent "${ agentName }". Agents: ${ Object.keys( suite.agents ).join( ', ' ) }.` );
	}

	if ( ![ 'allowlist', 'open' ].includes( options.network ) ) {
		throw new Error( `Unknown network mode: ${ options.network }. Use \`allowlist\` or \`open\`.` );
	}

	if ( options.record && ( isPartial || options[ 'no-judge' ] || options.network !== 'allowlist' || !options.history ) ) {
		throw new Error( '`--record` needs `--history`, the allowlists, the judge, and all groups, tasks, and runs.' );
	}

	if ( options[ 'env-file' ] ) {
		await loadEnvFile( options[ 'env-file' ] );
	}

	const runs = options.runs === undefined ? suite.runs : parsePositiveInteger( options.runs, '--runs' );
	const concurrency = options.concurrency === undefined ? suite.concurrency : parsePositiveInteger( options.concurrency, '--concurrency' );
	const groups = selectGroups( suite, agentName );
	const commit = git( [ 'rev-parse', 'HEAD' ] );
	const branch = process.env.CIRCLE_BRANCH ?? git( [ 'rev-parse', '--abbrev-ref', 'HEAD' ] );
	const createdAt = new Date().toISOString().replace( /\.\d+Z$/, 'Z' );
	const id = `${ createdAt.replaceAll( /[-:]/g, '' ) }-${ commit.slice( 0, 7 ) }`;
	const outDir = upath.resolve( options.out ?? upath.join( EVALS_DIRECTORY, '.out', id ) );
	const harborVersion = getHarborVersion();
	const judgeApiKey = JUDGE_API_KEY_VARIABLES.map( name => process.env[ name ] ).find( Boolean );
	const judgeRuns = !options[ 'no-judge' ];
	const key = makeBaselineKey( { suiteHash: await hashSuiteFiles(), agent: agentName, harborVersion } );
	const history = options.history ? await loadHistory( options.history ) : [];

	if ( judgeRuns && !judgeApiKey ) {
		throw new Error( `The judge needs an API key in ${ JUDGE_API_KEY_VARIABLES.join( ' or ' ) }. Use \`--no-judge\` to skip it.` );
	}

	// Harbor resumes a job in an existing folder, so the results of an earlier batch could count in this one.
	if ( ( await fs.readdir( outDir ).catch( () => [] ) ).length ) {
		throw new Error( `The output folder ${ outDir } is not empty. Give a new folder in \`--out\`.` );
	}

	await fs.mkdir( outDir, { recursive: true } );
	log( `Batch ${ id }: agent ${ agentName }, ${ runs } runs, baseline key ${ key }. Output: ${ outDir }` );

	// The arms of this batch. A comparable recorded run replaces the baseline arm and the arm without skills.
	const previousRun = findLatestRun( history, key, 'skill' );
	const noSkillRun = findLatestRun( history, key, 'no-skill' );
	const candidate = await exportSkills( { ref: options.skills, target: upath.join( outDir, 'arms', 'skill' ) } );
	let baseline = null;

	if ( !previousRun ) {
		const baselineRef = options.baseline ?? defaultBaselineRef( history, branch );
		const baselineCommit = git( [ 'rev-parse', '--verify', `${ baselineRef }^{commit}` ] );

		// A baseline commit with the same skills, for example a branch that changes only the evals, needs no baseline arm.
		if ( candidate.dirty || git( [ 'rev-parse', `${ baselineCommit }:skills` ] ) !== git( [ 'rev-parse', `${ candidate.commit }:skills` ] ) ) {
			baseline = await exportSkills( { ref: baselineCommit, target: upath.join( outDir, 'arms', 'baseline' ) } );
		}
	}

	log( previousRun ?
		`Previous: the recorded run ${ previousRun.id }.` :
		`Previous: ${ baseline ? `the baseline arm with the skills of ${ baseline.commit }` : 'none (the baseline commit has the same skills)' }.` );
	log( `Without skill: ${ noSkillRun ? `the recorded run ${ noSkillRun.id }` : 'runs in this batch' }.` );

	const tasks = groups.flatMap( group => group.tasks );
	const starters = await readTaskStarters( tasks );
	const taskSecrets = await readTaskSecrets( tasks );

	const secretNames = [ ...( suite.secrets ?? [] ), ...taskSecrets.keys() ];

	for ( const [ name, tasksOfSecret ] of taskSecrets ) {
		if ( !process.env[ name ] ) {
			throw new Error( `The tasks ${ tasksOfSecret.join( ', ' ) } need the variable ${ name }. Set it, for example in \`--env-file\`.` );
		}
	}

	log( 'Building the images...' );
	const images = buildImages( starters.values() );

	await copyTasks( { tasks, target: upath.join( outDir, 'tasks' ), network: options.network } );

	const trials = [];
	const jobProblems = [];
	const expected = [];

	for ( const group of groups ) {
		const arms = [ { arm: 'skill', skillsDir: candidate.dir } ];

		if ( baseline ) {
			arms.push( { arm: 'baseline', skillsDir: baseline.dir } );
		}

		if ( group.arms.includes( 'no-skill' ) && !noSkillRun ) {
			arms.push( { arm: 'no-skill', skillsDir: null } );
		}

		const configPath = upath.join( outDir, 'jobs', `${ group.name }.json` );
		const config = makeJobConfig( {
			name: group.name,
			jobsDir: upath.join( outDir, 'jobs' ),
			taskDirs: group.tasks.map( task => upath.join( outDir, 'tasks', task ) ),
			agent,
			agentKwargs: group.agentKwargs?.[ agentName ] ?? {},
			arms,
			runs,
			concurrency,
			verify: group.verify
		} );

		await fs.mkdir( upath.dirname( configPath ), { recursive: true } );
		await fs.writeFile( configPath, JSON.stringify( config, null, '\t' ) + '\n' );

		log( `Running the group "${ group.name }": ${ group.tasks.length } tasks, arms ${ arms.map( ( { arm } ) => arm ).join( ', ' ) }...` );
		const exitCode = await runHarborJob( {
			configPath,
			envFile: options[ 'env-file' ] ?? null,
			logPath: upath.join( outDir, 'jobs', `${ group.name }.log` )
		} );

		// A failed job can leave runs that it did not finish, so the batch is incomplete.
		if ( exitCode !== 0 ) {
			jobProblems.push( `Harbor ended the group "${ group.name }" with the exit code ${ exitCode }. See \`jobs/${ group.name }.log\`.` );
			log( `Harbor ended with the exit code ${ exitCode }. See ${ upath.join( outDir, 'jobs', `${ group.name }.log` ) }.` );
		}

		const redactedFiles = await redactSecrets( upath.join( outDir, 'jobs' ), secretNames );

		if ( redactedFiles ) {
			log( `Removed the values of the secret variables from ${ redactedFiles } files.` );
		}

		trials.push( ...await readTrials( {
			jobDir: upath.join( outDir, 'jobs', group.name ),
			arms,
			verify: group.verify,
			stopAtTurnLimit: group.stopAtTurnLimit,
			turnLimitError: agent.turnLimitError
		} ) );
		expected.push( ...arms.flatMap( ( { arm } ) => group.tasks.map( task => ( { arm, task, runs } ) ) ) );
	}

	log( `Grading ${ trials.length } runs...` );
	const judge = judgeRuns ? createJudge( { settings: suite.judge, apiKey: judgeApiKey } ) : null;
	const probe = createHttpProbe();
	const graded = await Promise.all( trials.map( async trial => ( {
		name: trial.name,
		arm: trial.arm,
		task: trial.task,
		valid: trial.valid,
		problem: trial.problem,
		dir: upath.relative( outDir, trial.dir ),
		hasTrajectory: Boolean( trial.trajectory ),
		outcomes: trial.valid ?
			await evaluateChecks( { suite, agentTrajectory: agent.trajectory, trial, judge: judge?.judge ?? null, probe } ) :
			{}
	} ) ) );

	const summary = {
		schemaVersion: SUMMARY_SCHEMA_VERSION,
		id,
		createdAt,
		commit,
		branch,
		key,
		network: options.network,
		partial: isPartial,
		recorded: options.record,
		alarms: agentName === suite.defaultAgent,
		agent: { name: agentName, harbor: agent.harbor },
		harborVersion,
		judge: judgeRuns ?
			{ ran: true, ...suite.judge, systemPrompt: JUDGE_SYSTEM_PROMPT, usage: judge.usage } :
			{ ran: false },
		images,
		arms: {
			'skill': { source: 'run', skillsRef: options.skills, commit: candidate.commit, dirty: candidate.dirty },
			'baseline': baseline ? { source: 'run', commit: baseline.commit } : null,
			'no-skill': noSkillRun ?
				{ source: 'recorded', run: noSkillRun.id } :
				( expected.some( ( { arm } ) => arm === 'no-skill' ) ? { source: 'run' } : null )
		},
		trials: graded
	};

	const columns = {
		candidate: {
			label: 'Candidate',
			description: `the skills of \`${ candidate.commit.slice( 0, 7 ) }\`` +
				( options.skills === 'worktree' && candidate.dirty ? ', with changes that are not committed' : '' ),
			trials: graded.filter( trial => trial.arm === 'skill' )
		},
		previous: previousRun ? {
			label: 'Previous',
			description: `the skill arm of the recorded run ${ previousRun.id } (commit \`${ previousRun.commit.slice( 0, 7 ) }\`)`,
			trials: previousRun.trials.filter( trial => trial.arm === 'skill' )
		} : baseline ? {
			label: 'Previous',
			description: `the skills of \`${ baseline.commit.slice( 0, 7 ) }\`, run in this batch`,
			trials: graded.filter( trial => trial.arm === 'baseline' )
		} : null,
		noSkill: noSkillRun ? {
			label: 'Without skill',
			description: `the arm without skills of the recorded run ${ noSkillRun.id }`,
			trials: noSkillRun.trials.filter( trial => trial.arm === 'no-skill' )
		} : graded.some( trial => trial.arm === 'no-skill' ) ? {
			label: 'Without skill',
			description: 'the arm without skills, run in this batch',
			trials: graded.filter( trial => trial.arm === 'no-skill' )
		} : null
	};

	const rows = compareChecks( { suite, tasks, columns } );
	const incomplete = [ ...jobProblems, ...findIncomplete( { trials: graded, expected } ) ];
	const verdict = decide( { rows, incomplete, alarms: summary.alarms } );

	summary.complete = incomplete.length === 0;
	summary.verdict = {
		failed: verdict.failed,
		regressions: verdict.regressions.map( row => ( { task: row.task, check: row.check.id } ) ),
		incomplete
	};

	// CircleCI shows no folder pages for the artifacts, so a run links to a file of its folder.
	const blocks = buildReport( {
		suite, summary, columns, rows, verdict, history,
		linkTrial: trial => `${ trial.dir }/${ trial.hasTrajectory ? 'agent/trajectory.json' : 'result.json' }`
	} );
	const markdown = renderMarkdown( blocks );
	const html = renderHtml( blocks, `Skill evals ${ id }` );

	await fs.writeFile( upath.join( outDir, 'summary.json' ), JSON.stringify( summary, null, '\t' ) + '\n' );
	await fs.writeFile( upath.join( outDir, 'report.md' ), markdown );
	await fs.writeFile( upath.join( outDir, 'report.html' ), html );

	const skippedFiles = await writeBundle( { outDir, bundleDir: upath.join( outDir, 'bundle' ), report: markdown, reportHtml: html, summary } );

	if ( skippedFiles.length ) {
		log( `The bundle leaves out ${ skippedFiles.length } large files, for example ${ skippedFiles[ 0 ] }.` );
	}

	if ( options.record ) {
		// The history has no transcripts, so its report has no links to the runs.
		const path = await recordRun( options.history, summary, renderMarkdown( buildReport( {
			suite, summary, columns, rows, verdict, history, linkTrial: () => null
		} ) ) );

		log( `Recorded the batch in the history: ${ path }` );
	}

	log( `${ verdict.failed ? 'FAILED' : 'PASSED' }: ${ verdict.regressions.length } alarm checks dropped significantly, ` +
		`${ verdict.incomplete.length } problems make the batch incomplete.` );
	log( `The report: ${ upath.join( outDir, 'report.html' ) }` );

	return verdict.failed ? 1 : 0;
}

// The groups of the batch: the groups in `--groups`, or else all groups of the agent (`groups` in its config, or else
// all groups of the suite).
function parsePositiveInteger( value, option ) {
	const number = Number( value );

	if ( !Number.isInteger( number ) || number < 1 ) {
		throw new Error( `\`${ option }\` must be a positive integer, not "${ value }".` );
	}

	return number;
}

function selectGroups( suite, agentName ) {
	const agentGroups = suite.agents[ agentName ].groups ?? Object.keys( suite.groups );
	const groupNames = options.groups ? options.groups.split( ',' ) : agentGroups;
	const taskNames = options.tasks ? options.tasks.split( ',' ) : null;
	const groups = [];

	for ( const name of groupNames ) {
		const group = suite.groups[ name ];

		if ( !group ) {
			throw new Error( `The suite has no group "${ name }". Groups: ${ Object.keys( suite.groups ).join( ', ' ) }.` );
		}

		if ( !agentGroups.includes( name ) ) {
			throw new Error( `The agent "${ agentName }" does not run the group "${ name }". Its groups: ${ agentGroups.join( ', ' ) }.` );
		}

		const tasks = taskNames ? group.tasks.filter( task => taskNames.includes( task ) ) : group.tasks;

		if ( tasks.length ) {
			groups.push( { ...group, name, tasks } );
		}
	}

	for ( const task of taskNames ?? [] ) {
		if ( !groups.some( group => group.tasks.includes( task ) ) ) {
			throw new Error( `The task "${ task }" is in none of the selected groups.` );
		}
	}

	return groups;
}

// The skills to compare with, when the history has no comparable run: the last recorded commit, or else the commit
// before this one on `master`, or the merge base with `master` on other branches.
function defaultBaselineRef( history, branch ) {
	if ( history.length ) {
		return history.at( -1 ).commit;
	}

	if ( branch === 'master' ) {
		return 'HEAD^1';
	}

	try {
		return git( [ 'merge-base', 'HEAD', 'origin/master' ] );
	} catch {
		git( [ 'fetch', '--quiet', 'origin', 'master' ] );

		return git( [ 'merge-base', 'HEAD', 'FETCH_HEAD' ] );
	}
}

function log( message ) {
	console.log( `[evals] ${ message }` );
}
