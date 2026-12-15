#!/bin/bash

# @license Copyright (c) 2026-2026, CKSource Holding sp. z o.o. All rights reserved.
# For licensing, see LICENSE.md.

# Gets or stores the history of the eval results: the `eval-results` branch of the private repository
# `ckeditor/skills-evals`. The history holds the summaries and the reports of the recorded batches. CI gives the deploy
# key of that repository (base64) in `EVALS_HISTORY_DEPLOY_KEY`. Without the key, `fetch` makes an empty history, so a
# batch runs its own baselines, and `push` fails. See `evals/README.md`.
#
# Usage:
#   scripts/ci/evals-history.sh fetch <folder>
#   scripts/ci/evals-history.sh push <folder> <commit message>

set -euo pipefail

REPOSITORY="git@github.com:ckeditor/skills-evals.git"
BRANCH="eval-results"

use_deploy_key() {
	local key_file

	key_file="$( mktemp )"
	printf '%s' "$EVALS_HISTORY_DEPLOY_KEY" | base64 --decode > "$key_file"
	chmod 600 "$key_file"

	# The checkout key of this repository is also for github.com, so Git must use only the deploy key.
	export GIT_SSH_COMMAND="ssh -i $key_file -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
}

case "${1:-}" in
	fetch)
		folder="$2"

		if [ -z "${EVALS_HISTORY_DEPLOY_KEY:-}" ]; then
			echo "EVALS_HISTORY_DEPLOY_KEY is not set, so the batch has no history."
			mkdir -p "$folder"
			exit 0
		fi

		use_deploy_key

		if git ls-remote --exit-code --heads "$REPOSITORY" "$BRANCH" > /dev/null; then
			git clone --quiet --depth 1 --branch "$BRANCH" "$REPOSITORY" "$folder"
		else
			# The first recorded batch creates the branch.
			git init --quiet --initial-branch "$BRANCH" "$folder"
			git -C "$folder" remote add origin "$REPOSITORY"
		fi
		;;

	push)
		folder="$2"
		message="$3"

		if [ ! -d "$folder/.git" ]; then
			echo "The history has no repository, because EVALS_HISTORY_DEPLOY_KEY is not set. The results are not recorded." >&2
			exit 1
		fi

		use_deploy_key

		git -C "$folder" add --all

		if git -C "$folder" diff --cached --quiet; then
			echo "The history has no new results."
			exit 0
		fi

		git -C "$folder" -c user.name=CKEditorBot -c user.email=ckeditor-bot@cksource.com commit --quiet --message "$message"

		for attempt in 1 2 3 4 5; do
			if git -C "$folder" push --quiet origin "HEAD:$BRANCH"; then
				echo "Stored the results in the history."
				exit 0
			fi

			# Another batch stored its results at the same time. Each batch adds its own folder, so the rebase has no conflicts.
			echo "The push failed (attempt $attempt). Rebasing on the latest history..."
			sleep $(( attempt * 5 ))
			git -C "$folder" pull --quiet --rebase origin "$BRANCH"
		done

		exit 1
		;;

	*)
		echo "Usage: $0 fetch <folder> | push <folder> <commit message>" >&2
		exit 2
		;;
esac
