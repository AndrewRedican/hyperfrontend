# version-check

Compares a project's manifest and changelog with what its commits call for, so CI can confirm that a push carried the bump its commits earn. It writes nothing: it is the read-only half of the release flow.

```json
{
  "version-check": {
    "executor": "@hyperfrontend/workspace:version-check"
  }
}
```

| Option                  | What it does                                                                                                                                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--skipIfVersionCommit` | Passes when the head commit is the project's own version commit; defaults to true                                                                                                                                                                                                                                   |
| `--repository`          | How compare links are resolved: inferred, disabled or given; the root manifest's repository when unset. Its [`hosts`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/models/#api-RepositoryResolution-prop-hosts) declares hosts whose names do not say what they run, such as a Forge instance |
| `--maxCommitFallback`   | How many commits the flow reads at most; defaults to 500                                                                                                                                                                                                                                                            |
| `--scopeFiltering`      | Which commit scopes count for the project                                                                                                                                                                                                                                                                           |
| `--verbose, --quiet`    | More or less output                                                                                                                                                                                                                                                                                                 |

A failing check names the remedy: run the project's version target and push again. In a workspace whose push steps run the version batch, `hf push` does both.
