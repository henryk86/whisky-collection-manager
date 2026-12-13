#!/usr/bin/env bash
# Record the exact checked checkout; never upload an empty or inferred SHA.
set -euo pipefail

kind=${1:?Missing check kind}
case "$kind" in
    checks|quality) ;;
    *) echo 'Invalid check kind' >&2; exit 1 ;;
esac

# Container jobs can have a different HOME/owner from actions/checkout.
# Limit the safe.directory override to the actual checked-out workspace.
tested_commit=$(git -c "safe.directory=$GITHUB_WORKSPACE" -C "$GITHUB_WORKSPACE" rev-parse --verify 'HEAD^{commit}')
tested_tree=$(git -c "safe.directory=$GITHUB_WORKSPACE" -C "$GITHUB_WORKSPACE" rev-parse --verify 'HEAD^{tree}')
if [[ ! "$tested_commit" =~ ^[0-9a-f]{40}$ || ! "$tested_tree" =~ ^[0-9a-f]{40}$ || "$tested_commit" != "$GITHUB_SHA" ]]; then
    echo 'Invalid tested commit/tree or checkout differs from the workflow SHA' >&2
    exit 1
fi

case "$GITHUB_EVENT_NAME" in
    push)
        head=$tested_commit
        pr=''
        ;;
    pull_request)
        head=${PR_HEAD:-}
        pr=${PR_NUMBER:-}
        if [[ ! "$head" =~ ^[0-9a-f]{40}$ || ! "$pr" =~ ^[1-9][0-9]*$ ]]; then
            echo 'Invalid pull request evidence identity' >&2
            exit 1
        fi
        ;;
    *) echo 'Unsupported check evidence event' >&2; exit 1 ;;
esac

# Pass validated values as arguments rather than exporting command substitutions.
node -e 'const [head, commit, tree, event, kind, pr] = process.argv.slice(1); console.log(JSON.stringify({head, commit, tree, event, kind, pr: pr ? Number(pr) : null}))' \
    "$head" "$tested_commit" "$tested_tree" "$GITHUB_EVENT_NAME" "$kind" "$pr" \
    > "$RUNNER_TEMP/checked-tree.json"
