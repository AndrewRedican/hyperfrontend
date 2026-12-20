# Custom GitHub Actions

This directory contains reusable composite actions for the hyperfrontend monorepo workflows.

## Available Actions

### setup-monorepo

**Purpose**: Sets up the Node.js environment, caches npm dependencies, and installs packages for the monorepo.

**Location**: `.github/actions/setup-monorepo/action.yml`

**Outputs**:

- `cache-hit`: Boolean indicating whether npm cache was hit

**Usage**:

```yaml
- name: Setup monorepo
  uses: ./.github/actions/setup-monorepo
```

**What it does**:

1. Sets up the Node.js version `.nvmrc` names (the same one package.json engines requires)
2. Caches npm dependencies using `package-lock.json` hash; no task output is cached
3. Installs dependencies with `npm ci`

---

## Design Principles

### Composability

Actions are designed to be used together in workflows:

```yaml
- uses: ./.github/actions/setup-monorepo
- run: node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts version-check --base "origin/$BASE_REF" --head HEAD
  env:
    GITHUB_TOKEN: ${{ github.token }}
    BASE_REF: ${{ github.base_ref }}
```

The selection of work is not an action: the `plan` job runs `tools/pipeline/bin/pipeline.ts plan`, the `version-check` job runs `pipeline.ts version-check`, and the `environment` jobs run `pipeline.ts run`. The workflow files hold only what GitHub itself must read (triggers, permissions, runners, caches, artifacts, secrets, timeouts); selection, ordering, parallelism, failure propagation and publish gating live in `tools/pipeline/src/pipeline`.

### Reusability

Actions can be used across multiple workflows (PR, main, deployment) without duplication.

### Simplicity

Each action has a single, clear responsibility and minimal inputs.

### Security

Actions use pinned versions of third-party actions with commit SHAs.

## Testing Custom Actions

Test actions locally using [act](https://github.com/nektos/act):

```bash
# Test in the context of a workflow
act pull_request -j plan -W .github/workflows/ci-pr.yml

# Test with specific inputs
act pull_request -W .github/workflows/ci-pr.yml
```

## Maintenance

### Updating Actions

When updating an action:

1. Make changes to the `action.yml` file
2. Test locally with `act`
3. Update this documentation
4. Update any workflows that use the action
5. Test in a PR before merging

### Adding New Actions

When adding a new action:

1. Create directory: `.github/actions/<action-name>/`
2. Create `action.yml` with clear inputs/outputs
3. Document in this README
4. Add usage examples
5. Test with `act`

### Common Issues

**Action not found**:

- Ensure the action is checked out (repository must be checked out first)
- Verify the path is correct (e.g., `./.github/actions/setup-monorepo`)

**Inputs not working**:

- Check input types (all inputs are strings in GitHub Actions)
- Use quotes for boolean values: `'true'` not `true`

**Outputs not available**:

- Ensure the action has an `id` in the workflow step
- Reference outputs with `${{ steps.<id>.outputs.<output-name> }}`

## Examples

### Pull request pattern

The shape `ci-pr.yml` follows: one `plan` job decides the work, `version-check` gates it, and each environment runs its part of the plan.

```yaml
jobs:
  plan:
    runs-on: ubuntu-latest
    outputs:
      environments: ${{ steps.plan.outputs.environments }}
      has-work: ${{ steps.plan.outputs.has-work }}
    steps:
      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6.0.2
        with:
          fetch-depth: 0
      - uses: ./.github/actions/setup-monorepo
      - run: npx hf format --check --all
      - id: plan
        run: >-
          node --import ./libs/workspace/src/hooks/index.ts
          tools/pipeline/bin/pipeline.ts plan
          --base "origin/${{ github.base_ref }}" --github-output

  version-check:
    needs: plan
    if: needs.plan.outputs.has-work == 'true'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6.0.2
        with:
          fetch-depth: 0
      - uses: ./.github/actions/setup-monorepo
      - env:
          GITHUB_TOKEN: ${{ github.token }}
          BASE_REF: ${{ github.base_ref }}
        run: >-
          node --import ./libs/workspace/src/hooks/index.ts
          tools/pipeline/bin/pipeline.ts version-check
          --base "origin/$BASE_REF" --head HEAD

  environment:
    needs: [plan, version-check]
    strategy:
      matrix: ${{ fromJSON(needs.plan.outputs.environments) }}
    runs-on: ${{ matrix.runner }}
    steps:
      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6.0.2
        with:
          fetch-depth: 0
      - uses: ./.github/actions/setup-monorepo
      - run: >-
          node --import ./libs/workspace/src/hooks/index.ts
          tools/pipeline/bin/pipeline.ts run --environment ${{ matrix.os }}
```

The real `environment` job downloads the plan the `plan` job uploaded rather than planning again; see [`ci-pr.yml`](../workflows/ci-pr.yml) and [`ci-main.yml`](../workflows/ci-main.yml).

## Future Enhancements

Potential actions to add:

- **publish-package**: Publishes npm packages with versioning
- **deploy-demo**: Deploys demo applications
- **create-release**: Creates GitHub releases with changelogs
- **notify-slack**: Sends notifications to Slack
- **update-coverage**: Updates coverage badges/reports
