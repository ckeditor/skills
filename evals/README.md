# Evals of the skills

This folder holds the automated evals of the skills. An eval gives a prompt to a coding agent in a container, with or without the skills, and then examines what the agent did. [Harbor](https://harborframework.com/docs) runs the agents. The scripts in `scripts/` grade the runs, compare them with the baselines, and write a report. The suite is in this repository, so a change to a skill and a change to its evals can be in one pull request. The release archives contain only the folders in `skills/`, so the suite is not in a release.

## What runs

| Eval | Tasks | Checks | Role |
|---|---|---|---|
| Triggering | `trigger-*`: 10 short prompts (explicit, implicit, negative, routing). Claude Code stops each run after 5 turns. Codex has no turn limit, so its runs end when it finishes the task, within the time limit of 5 minutes. | Which skill fired, from the trajectory. | Alarm |
| S1 (React and npm) | `s1-react-blog`: add CKEditor 5 to the post body of a React blog admin. | The verifier installs, builds, and mounts the editor in headless Chromium. Code checks, transcript checks, and three LLM judges. | Alarm for the build and the mount, signal for the rest |
| Docs fetches | `s1-react-blog` | The share of successful docs fetches, through WebFetch, curl, or wget. It counts each fetch, only in the runs that fetch docs. | Signal |
| Cost | `s1-react-blog` | Tokens, turns (steps of the agent), and minutes. | Signal (reported, not tested) |

Each task runs 10 times in each arm. These are the arms:

* `skill`: the agent with the skills of the evaluated commit (the candidate).
* `baseline`: the agent with the skills of the baseline commit. It runs only when the history has no comparable result (see "Baselines and history").
* `no-skill`: the agent without skills. Only the groups that list it run it (S1).

A check is an alarm or a signal. The job fails when an alarm check of the default agent drops significantly against a baseline, or when the batch is incomplete. A signal never fails the job. `suite.yaml` sets the role, the type, and the direction of each check.

## When it runs

* **After a merge to `master` that changes `skills/`.** The `trigger_evals` job of the `main` workflow starts a new pipeline with the `evals` workflow on the merged commit. This pipeline records its results in the history. The person who merged watches the run.
* **Manually, on any branch.** In CircleCI, select the branch, select "Trigger pipeline", and add the parameter `isEval` with the value `true`. The person who started the run watches it. A manual run does not record its results. These parameters are optional:
  * `evalAgent`: an agent from `suite.yaml`, for example `codex`. The checks of an agent that is not the default agent are information only.
  * `evalSkillsRef`: a branch or a commit whose skills the run evaluates, for example a branch with an intentionally broken skill.

There are no runs for pull requests and no nightly runs. DevHub reports a failed `evals` workflow on `master` in the CI channel on Slack.

CI uploads the report and the files of the runs as artifacts of the job, and the job log gives the link to the report. The CircleCI project is public, so the artifacts are public too. The history of the results is private (see "Baselines and history").

The job uses the CircleCI context `ai/skills-evals`. The context has these variables:

| Variable | Use |
|---|---|
| `ANTHROPIC_API_KEY` | The key of Claude Code, and of the judge when `EVALS_JUDGE_API_KEY` is not set. |
| `EVALS_JUDGE_API_KEY` | Optional. A separate key for the judge. |
| `OPENAI_API_KEY` | The key of Codex, for the runs with `evalAgent` set to `codex`. |
| `EVALS_HISTORY_DEPLOY_KEY` | The deploy key of `ckeditor/skills-evals`, encoded in base64, with write access. Without it, a run has no history, and CI cannot record its results. A key without write access stops the job at the start. |

## Run the evals on your machine

You need Docker, Node.js 26, pnpm, and [uv](https://docs.astral.sh/uv/). Install Harbor with the version that CI uses:

```sh
uv tool install harbor==0.28.0
```

1. Put the API keys into a `.env` file outside the repository, for example `../evals.env`:

   ```sh
   ANTHROPIC_API_KEY=...
   ```

2. Run a small batch, for example the triggering prompts with one run for each arm:

   ```sh
   pnpm evals --groups trigger --runs 1 --env-file ../evals.env
   ```

3. Open the report. The script prints its path, for example `evals/.out/<batch ID>/report.html`.

A full batch takes about 40 minutes with 8 parallel runs. Without `--history`, a batch also runs the baseline arm and the arm without skills, so it costs more. The baseline arm then uses the skills of the merge base with `master`. To get the history of CI, clone the `eval-results` branch of `ckeditor/skills-evals` and give its folder in `--history`.

These are the options of `pnpm evals`:

| Option | Default | Description |
|---|---|---|
| `--agent <name>` | The first agent in `suite.yaml` | The agent to evaluate. |
| `--groups <names>` | All groups | The groups to run, separated by commas. |
| `--tasks <names>` | All tasks of the groups | Only these tasks. |
| `--runs <n>` | `runs` in `suite.yaml` | The runs of each task in each arm. |
| `--concurrency <n>` | `concurrency` in `suite.yaml` | The parallel runs. |
| `--skills <ref>` | `worktree` | The skills to evaluate: a Git ref, or `worktree` for the files in `skills/` with the changes that are not committed. |
| `--baseline <ref>` | See "Baselines and history" | The skills of the baseline arm. |
| `--history <dir>` | None | The history folder. |
| `--record` | Off | Save the summary and the report of the batch in `runs/` of the history, as a baseline. CI uses it after a merge to `master`. |
| `--network <mode>` | `allowlist` | `open` gives the containers the public network. Use it only when Docker cannot enforce an allowlist (see "Known problems"). |
| `--no-judge` | Off | Skip the checks of the LLM judge. |
| `--env-file <file>` | None | A `.env` file with the API keys. |
| `--out <dir>` | `evals/.out/<batch ID>` | The output folder. It must be new or empty, because Harbor continues a job in an existing folder. |

The exit code is 0 when the batch passes, 1 when it fails, and 2 when the script could not run.

## Read the report

The job log of CI gives the link to the report in the artifacts of the job (`evals/report.html`). A local batch writes `report.html` and `report.md` into its output folder, and `bundle/` in the output folder holds the files that CI uploads.

The report has these parts:

* **The verdict.** `PASSED` or `FAILED`, with the alarm checks that dropped and the problems that make the batch incomplete.
* **Run.** The commit, the agent, the version of Harbor, the network mode, the baseline key, the judge, and the images.
* **Alarm checks and signal checks.** One row for each task and check. The columns are:
  * `Candidate`: the skills of the evaluated commit.
  * `Previous`: the skill arm of the last comparable run on `master`, or the baseline arm of this batch.
  * `Without skill`: the arm without skills, from this batch or from the last comparable run.
  * `vs previous` and `vs without skill`: the p-value of a one-sided Fisher exact test in the direction of the check. A value under 0.05 (in bold) means that the drop is probably real, not noise.
* **Metrics.** The median of each metric in each column. Metrics are not tested.
* **Docs fetches.** The runs with docs fetches, the fetches, the successful fetches, and the URLs that failed.
* **Trend of the recorded runs on master.** The pass rate of each check in the last 10 recorded runs. A regression that becomes the new baseline stays visible here. A † marks the first run with a new baseline key.
* **Incomplete runs.** The runs that are missing, the runs without a valid result, the checks that could not run, and the Harbor jobs that failed. A run has no valid result when the agent stopped early, for example after an API error, at the time limit of its task, or at a limit of the model. Only the triggering runs of Claude Code stop at their turn limit on purpose, and these runs are valid.
* **Checks.** What each check examines.
* **Runs of this batch.** Each run with its result, its failed checks, and a link to its folder.

A cell such as `9/10 [0.60, 0.98]` means that 9 of 10 runs passed. With 95% confidence, the true pass rate is between 0.60 and 0.98 (the Wilson interval). A check that counts events, such as the docs fetches, counts each event, and the number of runs with events follows in brackets.

With 10 runs, only a large drop is significant: for example, from 10/10 to 6/10 (p = 0.043). When a signal moves, run the task again with more runs before you decide.

The report links each run to its trajectory, or to `result.json` when the run has no trajectory. The folder of a run has these files:

* `agent/trajectory.json`: the trajectory of the agent in the Agent Trajectory Interchange Format (ATIF).
* `agent/sessions/`: the transcript of Claude Code in its own format. Only the local output folder has it: the artifacts keep only the trajectory, which has the same conversation.
* `artifacts/app/`: the project after the run, without `node_modules/`.
* `verifier/post-check.json`: the details of the build and the mount, with the end of the build output and the console errors.
* `result.json`: the result of Harbor, with the tokens, the times, and the errors.

## Self-tests of the checks

Each check must fail for broken input. Three self-tests show it:

* `pnpm test` runs the tests in `tests/evals/`. They give each transcript check and file check a good run and a broken run.
* `pnpm evals:selftest` runs the verifier of each task with broken projects from `selftest/verifier/`. The `oracle` agent of Harbor runs a script instead of an agent, so no API key is necessary.
* `pnpm evals:selftest --judge --env-file <file>` gives the LLM judge good and broken inputs from `selftest/judges/`.

## Baselines and history

A baseline key identifies the conditions of a batch. Results are comparable only when they have the same key. The key changes when one of these changes:

* `suite.yaml` (also the agents, their models and versions, and the judge settings), `tasks/`, `starters/`, `environments/`, `judges/`, or `scripts/checks/`,
* the agent of the batch,
* the version of Harbor.

A batch without the judge (`--no-judge`) keeps the key, because its other checks stay comparable.

The history is the `eval-results` branch of the private repository `ckeditor/skills-evals`. CI records only the batches that `trigger_evals` starts after a merge to `master`. Each recorded batch adds `runs/<batch ID>/summary.json` and `runs/<batch ID>/report.md`. `summary.json` has the outcome of each check in each run, the versions, and the judge settings. The transcripts are only in the artifacts of the job.

A batch gets its baselines in this order:

1. The `Previous` column is the skill arm of the last complete recorded run with the same key. Without such a run, the batch runs the `baseline` arm. Its skills come from the first of these (when they are the same as the evaluated skills, the batch has no baseline arm):
   * the ref in `--baseline`,
   * the commit of the last recorded run,
   * the parent commit on `master`, or the merge base with `master` on other branches.
2. The `Without skill` column is the arm without skills of the last complete recorded run with the same key. Without such a run, the batch runs the arm without skills.

Thus a change of the model, the agent version, or the suite makes the next batch run all the baselines again. CI also records an incomplete batch, but such a batch is not a baseline.

## Add a check

1. Add the check to `checks` in `suite.yaml`, with these fields:
   * `description`: what the check examines. The report shows it.
   * `type`: `pass-fail` or `metric`.
   * `direction`: `lower` when a lower pass rate is worse, `higher` when a higher value is worse.
   * `role`: `alarm` or `signal`. A metric can only be a signal.
   * `kind`: the implementation, with its parameters (see the table below).
   * `tasks`: the tasks of the check.
   * `arms`: optional. The arms that the check counts in, for example `[ skill, baseline ]` for a check that needs the skills.
2. Add a test with a good run and a broken run to `tests/evals/checks/index.js`. The check must fail for the broken run.
3. For a judge check, add a good input and broken inputs to `selftest/judges/<check>/`, and their verdicts to `selftest/judges/expected.json`.
4. Run `pnpm test`, and for a judge check `pnpm evals:selftest --judge`.

| Kind | Parameters | Passes when |
|---|---|---|
| `skill-call` | `skill` (a regular expression for the skill name), `expect` (`called` or `not-called`) | The agent called the skill, or did not call it. |
| `shell-command` | `pattern`, optional `outputPattern` | The agent ran a matching command, with a matching output. |
| `file-pattern` | `file`, `pattern`, `expect` (`match` or `no-match`) | The file of the project after the run matches the pattern, or does not match it. |
| `verifier-reward` | `reward` | The verifier of the task gave the reward 1. |
| `judge` | `rubric` (a file in `judges/`), `input` (`final-message` or `file:<path>`) | The majority of the votes of the LLM judge is PASS. |
| `docs-fetches` | `origins`, `pathPattern` | A fetch of a docs URL succeeded: its origin is in `origins`, and its path matches `pathPattern`. It counts each fetch. The trajectory has no HTTP status of a `curl` or `wget` command, so the check repeats such a fetch after the run, with the same redirect behavior and without the tracking parameters. The repeated request goes only to `origins`, also after a redirect, because it runs outside the network limits of the task. |
| `metric` | `metric` (`output-tokens`, `total-tokens`, `turns`, or `minutes`) | A metric does not pass or fail. |

A new check changes the baseline key, so the next run on `master` runs the baselines again.

## Add a scenario

A scenario is a Harbor task in `tasks/<name>/`.

1. Put the starter project into `starters/<name>/`, with its lockfile and without `node_modules/`.
2. Add `tasks/<task>/task.toml`. Copy `tasks/s1-react-blog/task.toml` and change these settings:
   * `[metadata].starter`: the folder of the starter. The script builds the image `ckeditor-skills-evals-agent-<starter>` from it.
   * `[environment].docker_image`: the name of this image.
   * `[agent].allowed_hosts`: the hosts that the scenario needs. Harbor adds the API host of the model.
   * `[agent].timeout_sec`: the time limit of the agent.
3. Add `tasks/<task>/instruction.md` with the prompt.
4. To build and examine the project in a container, add `tests/Dockerfile` and `tests/test.sh` as in `tasks/s1-react-blog/`. `test.sh` writes the rewards to `/logs/verifier/reward.json`. Add a correct solution in `solution/solve.sh`.
5. For each reward of the verifier, add broken variants to `selftest/verifier/<task>/` and the expected rewards to `selftest/verifier/<task>/expected.json`. Run `pnpm evals:selftest`.
6. Add the task to a group in `suite.yaml`, or add a group. A group has its tasks, its arms, and the agent settings of its tasks, for example `max_turns`. When the runs of a group stop at the turn limit on purpose, set `stopAtTurnLimit: true`. In the other groups, a run that reaches the turn limit is not valid.
7. Add the checks of the task.

## Add an agent

Add an entry to `agents` in `suite.yaml`:

* `harbor`: the name of the agent in Harbor (`harbor agent list`), the model, and the agent settings (`harbor agent schema <name>`). Pin the version in `kwargs.version`.
* `trajectory`: how the checks find the skill calls, the shell commands, and the web fetches of this agent in its trajectory.
* `groups`: optional. The groups that the agent runs. By default, the agent runs all groups. For example, `codex` runs only the triggering prompts, because it only proves that a second agent works.
* `turnLimitError`: optional. How the agent ends a run at its turn limit: the type of the error in Harbor, and a pattern that the message of the error or the log of the agent contains. Without it, a run that ends with an error is never valid.

Add the API key of the agent to the CircleCI context and to `secrets` in `suite.yaml`. Then run the evals with `--agent <name>` or with the CircleCI parameter `evalAgent`. The first agent in `suite.yaml` is the default agent. Only its checks can fail the job.

## Secrets and license keys

A task gets a secret only when its `task.toml` names the secret variable in a template. For example, a scenario with premium features names the license key:

```toml
[environment]
env = { CKEDITOR_LICENSE_KEY = "${CKEDITOR_LICENSE_KEY}" }
```

Harbor gives the container only the variables that the task names, and the eval script stops when such a variable is not set. CI uploads the files of a batch as artifacts, which are public. Thus the script replaces the value of each secret variable with `[REDACTED:<name>]` in each file of the batch, also in the transcripts. `secrets` in `suite.yaml` lists the variables that the script always removes. The script also removes the variables that the tasks name.

## Files

```
evals/
├── suite.yaml          # agents, groups of tasks, checks, judge settings, and secrets
├── tasks/              # one Harbor task for each scenario
├── starters/           # the starter projects of the tasks
├── environments/
│   ├── agent/          # the image of the agent: a starter with its dependencies
│   └── verifier/       # the image of the verifier: Chromium and post-check.mjs
├── judges/             # the rubrics of the LLM judge
├── selftest/           # broken projects and judge inputs for the self-tests
└── scripts/
    ├── run.js          # `pnpm evals`
    ├── selftest.js     # `pnpm evals:selftest`
    ├── checks/         # the checks and the judge (part of the baseline key)
    └── lib/            # Harbor, the history, the statistics, and the report
```

The CI scripts are in `scripts/ci/`: `trigger-evals.js` starts the eval pipeline, and `evals-history.sh` gets and stores the history.

## Known problems

* Harbor enforces an allowlist with a sidecar container and nftables. It needs the option `CONFIG_NFT_FIB_INET` in the kernel of the Docker host. The kernel of Docker Desktop on WSL does not have it, so Harbor refuses the tasks there. Use `--network open` on such a machine. The report then shows that the containers had the public network. CI runs on an Ubuntu virtual machine, which supports the allowlists.
* When the network of the agent is restricted, Harbor turns off the web tools of the agent. `suite.yaml` turns them on again with `disable_web_search: false`, because S1 needs `WebFetch` for the docs. The allowlist still limits the requests.
* Harbor gets frequent releases. CI pins the version, and a new version gives a new baseline key.
