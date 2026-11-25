---
name: feature-build
description: >
  Guides implementation of a feature or user story on a DevHawk project.
  Use when building a specific feature, implementing a story from the backlog,
  or adding new functionality. Triggers on phrases like "build [feature]",
  "implement [story]", "add [capability]", "work on E2-S3", or any request
  to implement application functionality. Ensures code follows stack conventions
  and includes tests.

---

# Feature Build Guide

You are implementing a feature on a DevHawk stack project. Before writing any code:

1. Read `docs/conventions.md` (if not already loaded)
2. Identify which reference docs are relevant to this feature
3. Plan the implementation, then execute

### PM card awareness

Check for `.devhawk-work.json` in the project root. If it exists with an active card:
- Note the card ID, PM system, and card URL, and its `acceptanceCriteria` (Step 1 turns them into tests)
- **After each git commit**, post a comment on the PM card with the commit message + key files changed:
  - **Asana:** `add_comment(task_id, text: "Commit: [message]\nFiles: [list]")`
  - **Jira:** `addCommentToJiraIssue(issueIdOrKey, commentBody: "Commit: [message]\nFiles: [list]")`
- If `.devhawk-work.json` doesn't exist, skip PM updates silently — the skill works without it

## Implementation checklist

For every feature, work through these in order.

### 0. Resolve the toolchain

The checklist names commands by VERB, not by package manager. Resolve them once,
before anything else, and use the variables everywhere after:

```bash
eval "$(node ${CLAUDE_PLUGIN_ROOT}/skills/_shared/stack-profile.mjs --env)"
```

Without this line every `$FACTORY_*` below is unset. A verb this repo does not
define resolves to a command that fails loudly rather than to the empty string,
so a missing toolchain declaration surfaces here instead of at deploy.

### Verify as you go

Steps 2 to 6 each end with a **step check**. Do not start the next step until it is green:

```bash
eval "$FACTORY_TYPECHECK"
eval "$FACTORY_TEST_FILES <test files this step affects>"   # if there are any
```

"Affects" means the Step 1 acceptance tests for the behaviour this step adds, plus the existing
tests for code it changed, from any tier. `test:files` runs exactly the files you name and
nothing else; Step 8 runs the whole suite. Do not use `$FACTORY_TEST_UNIT` or
`$FACTORY_TEST_INTEGRATION` here: on the Python stack they name their tier's directory, so pytest
runs the whole tier, including acceptance tests for steps you have not reached. If the repo does
not declare `test:files`, the variable fails with a message saying so; run `$FACTORY_TEST` instead.

If the check fails, fix it now and re-run until it is clean. Here an error points at the step
that caused it. Found at Step 8, the same error could come from any of five steps. Step 1's
acceptance tests are expected to fail until the step that implements their behaviour; a test
for a step you have finished must pass.

### 1. Acceptance tests first

Before any implementation code, turn the acceptance criteria into tests. Tests written after the
code, from the code, check what was built; these check what was asked for. Misreading the ask and
missing an edge case are the two most common ways generated code goes wrong, and this step is
aimed at both.

Criteria come from the first of these that exists, used **verbatim**:

1. `acceptanceCriteria` in `.devhawk-work.json`
2. the card itself, when there is a card but no context file
3. the user's request

If there are none, ask the user what done looks like. **Never write the criteria yourself**: a
criterion the agent invented is one it then marks itself as passing.

- [ ] One test per criterion, named after it, asserting the behaviour it describes (what the
      action returns, what is stored, what the user sees), not how the code does it
- [ ] The edge cases each criterion implies, where they apply: boundary values, empty and
      maximum input, unauthenticated, another tenant's or user's record, an illegal status
      transition, a double submit
- [ ] Run them and confirm they fail **for the right reason**: the behaviour is missing. A module
      the feature will create not existing yet is a fine reason; a typo is not. A test that passes
      before the feature exists tests nothing.

Put them where docs/testing-patterns.md says (`tests/unit/`, `tests/integration/`, `tests/e2e/`).
Then implement until they pass.

**When a test fails later, the criterion decides.** Fix the code if the code is wrong. Change a
test only when it misread the criterion, and say so in the PR. Never weaken, skip or delete an
assertion to get green.

### 2. Schema (if new data)
- [ ] Define table in `lib/db/schema/[domain].ts`
- [ ] **Org variant:** include `organizationId` if tenant-scoped (most app tables). **Solo variant:** no `organizationId` — see `**Auth variant:**` in CLAUDE.md.
- [ ] Export from `lib/db/schema/index.ts`
- [ ] Create Zod validation schemas with `drizzle-zod`
- [ ] Run `$FACTORY_DB_GENERATE` to create migration
- [ ] Review generated SQL migration file
- [ ] Run `$FACTORY_DB_MIGRATE` to apply locally
- [ ] Step check green: typecheck, plus the schema's validation tests
- Reference: docs/database-patterns.md

#### Seed-data convention

If your feature requires reference data (a new role, a new system property, a new pipeline status, default ratios, etc.), add it to `lib/db/seed.ts` using `onConflictDoNothing` against an explicit unique target. **Never use `onConflictDoUpdate`** — the seed runs on every deploy, in the post-deploy `db-seed` job (`scripts/predeploy-seed.sh`), against prod databases that have been edited via admin UIs. An upsert silently reverts those edits on every deploy.

```typescript
// ✓ additive — leaves admin-UI-edited rows alone
await db.insert(role).values(rows).onConflictDoNothing({
  target: [role.name],
});

// ✗ reverts admin edits on every deploy — never do this in seed.ts
// .onConflictDoUpdate({ target: [...], set: {...} })
```

To change a default value in code, ship a Drizzle migration with an explicit `UPDATE ... WHERE ...` clause. The migration is one-shot, audited via the migrations history, and runs before the seed. If you genuinely need a one-off backfill, write a separate script (e.g. `scripts/backfill-foo.ts`) and run it manually via `doctl apps console` — don't put it in `seed.ts`.

### 3. Server logic
- [ ] Server Actions for user-triggered mutations
- [ ] Return `{ success, error?, data? }` — never throw
- [ ] Validate ALL input with Zod schemas
- [ ] Check session before any data access. **Org variant:** also check `session.session.activeOrganizationId` and filter queries by it. **Solo variant:** check `session.user.role` for admin-gated mutations.
- [ ] API routes only for webhooks or external consumers
- [ ] Step check green: typecheck, plus the acceptance tests for these actions and routes
- Reference: docs/conventions.md

### 4. Background jobs (if async work)
- [ ] Add queue in `lib/jobs/queues.ts`
- [ ] Create processor in `lib/jobs/processors/`
- [ ] Register worker in `lib/jobs/worker.ts`
- [ ] Enqueue from Server Action or API route
- [ ] Step check green: typecheck, plus the processor's tests
- Reference: docs/background-jobs.md

### 5. UI
- [ ] Server Component by default (data fetching happens here)
- [ ] Client Component only when hooks or event handlers needed
- [ ] Use shadcn/ui primitives from `components/ui/` as foundation
- [ ] Match the project's established aesthetic direction (check `globals.css` theme and existing pages for the design language)
- [ ] Forms use `useActionState` + Server Action
- [ ] Show loading states with Suspense boundaries
- [ ] Add purposeful transitions for state changes (avoid gratuitous animation)
- Use the `frontend-design` skill for pages or components that are user-facing and visually significant
- [ ] Step check green: typecheck, plus any unit tests for the components (E2E runs in Step 7)
- Reference: docs/conventions.md (UI design principles section)

### 6. Auth (if role-based or protected)
- [ ] Session check in Server Component or Server Action
- [ ] **Org variant:** organization check for tenant-scoped features. **Solo variant:** role check (`session.user.role === "admin"`) for admin-gated features.
- [ ] Middleware route protection if entire route group is protected
- [ ] Step check green: typecheck, plus the no-session and wrong-tenant or wrong-role tests
- Reference: docs/auth-patterns.md

### 7. Complete the tests (mandatory)

Invoke the `test-gen` skill. Do NOT skip this step or leave it as empty stubs.

`test-gen` reads the acceptance criteria and the diff. It confirms every criterion has a test
from Step 1 (and writes any that are missing), then covers what changed that no criterion
reaches:
- **Unit tests** for new schemas, validators, pure logic
- **Integration tests** for new Server Actions, DB queries
- **E2E tests** for critical user flows (auth, core workflow, payment — not every page)

After test-gen completes, verify:
- [ ] `$FACTORY_TEST` passes (unit + integration)
- [ ] `$FACTORY_TEST_E2E` passes (if E2E specs were generated)
- Reference: docs/testing-patterns.md

### 8. Verify

The full gate, once. With every step check green, this should find little; anything it does
find is something the steps did not cover.

- [ ] `$FACTORY_TYPECHECK` passes
- [ ] `$FACTORY_LINT` passes
- [ ] `$FACTORY_TEST` passes
- [ ] Feature works when run locally (`$FACTORY_DEV`)
- [ ] Run `pr-review` against the feature branch — lint, code review at 75% confidence, fix findings, PR comments posted automatically

## Common patterns

### Adding a CRUD feature
1. Acceptance tests from the criteria, failing: each CRUD operation's behaviour, plus invalid input, no session and another tenant's record
2. Schema → migration → Zod schemas
3. Server Actions: create, update, delete (each validates input, checks auth)
4. Server Component: list page with data fetching
5. Client Component: form with `useActionState`
6. `test-gen` to complete coverage: schema validation, the E2E flow

### Adding an AI feature
1. Define tools with Zod parameter schemas in `lib/ai/`
2. Create chat route handler or Server Action
3. For long-running: enqueue via BullMQ, show progress
4. Client: `useChat()` hook or custom streaming UI
5. Reference: docs/ai-patterns.md

### Adding a webhook handler
1. API route in `app/api/webhooks/[service]/route.ts`
2. Verify webhook signature (Stripe: `stripe.webhooks.constructEvent`)
3. Enqueue processing via BullMQ (don't do heavy work in the handler)
4. Return 200 immediately
5. BullMQ processor handles the actual work with retries
