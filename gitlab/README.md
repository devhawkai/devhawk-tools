# GitLab CI kit for DevHawk factory projects

You need these files only if DevHawk's software factory works on your GitLab project
**and** you want it to release to production for you: open "Promote to production"
merge requests after staging passes, run releases asked for in Slack, and post release
notes. If the factory only builds and merges, you don't need anything here.

| File | What it does |
|---|---|
| [`release.yml`](release.yml) | The release jobs and rules your `.gitlab-ci.yml` includes |
| [`release-gate.py`](release-gate.py) | The `factory release gate` job's check: production deploys only if it passes. Python standard library only |
| [`example.gitlab-ci.yml`](example.gitlab-ci.yml) | A complete `.gitlab-ci.yml` showing where each piece goes |

## Set it up

1. Copy `release.yml` and `release-gate.py` into your repository as
   `.gitlab/factory/release.yml` and `.gitlab/factory/release-gate.py`.
2. In your `.gitlab-ci.yml`, add the `spec: inputs:` header and the `include:` exactly
   as `example.gitlab-ci.yml` has them. GitLab refuses the factory's release pipeline
   if any input is missing. You need GitLab 17.10 or later.
3. Add three jobs, with these exact names (the factory matches on them):
   - `factory promotion request`, after your staging deploy, extending
     `.factory-promotion-request`;
   - your production deploy job, extending `.factory-release` and needing
     `factory release gate`;
   - `factory release shipped`, after production deploys, extending
     `.factory-release-shipped`.
4. In **Settings > Access tokens**, create a project access token with role
   **Reporter** and scope `read_api`.
5. In **Settings > CI/CD > Variables**, add both of these, masked and protected:
   - `FACTORY_BOT_LOGIN`: the factory service account's username, which DevHawk gives you;
   - `FACTORY_GATE_TOKEN`: the token from step 4.
6. In `CODEOWNERS`, list who may approve a release as owners of
   `deploy/production.json`, e.g. `/deploy/production.json @alice @bob`. On GitLab
   Premium, also turn on **Require approval from code owners** for the default branch.

## What the gate allows

A production deploy runs only for one of these:

- the merge of a promotion merge request that changes only `deploy/production.json`,
  approved by a code owner other than its author;
- a release the factory starts, as its service account, for someone you named as a
  production approver;
- a break-glass run from **Build > Pipelines > Run pipeline** with `factory_release`
  set and a `release_reason`, by a code owner of `deploy/production.json`.

The gate refuses everything else, including schedules, trigger tokens and merge
request pipelines.

These files are kept in step with the factory. When they change, copy the new
versions into your project.
