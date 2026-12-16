# Forge instance

This repository's own Forge: bare Git repositories served over HTTPS, with pages to read them, tokens and sign-in, mirrors to and from other hosts, and backups that restore on an empty machine. It holds the first copy of this repository outside GitHub.

It is [`@hyperfrontend/forge/service`](../../libs/forge/src/service/README.md) with this repository's settings, and that README is where each route, limit and variable is explained. This service adds three things: the settings, the linter's Markdown parser for the READMEs its pages show, and the shipping of its lines to the log store. The [`service`](../../libs/workspace/src/executors/service/README.md) executor builds it into one file that runs with `node` alone, and the same file is the module its README render worker is started on. It needs Node.js 24 and Git 2.32.0 or later.

## Before it can sign anyone in

Two values of the `immutable` section of [`service.config.ts`](service.config.ts) come from the owner, and each is a change of the settings, so a build and a deploy:

1. **The Google client.** `GOOGLE_CLIENT_ID` holds a stand-in, and no one can sign in until it is replaced by the id of an OAuth client whose redirect address is `<origin>/-/auth/google/callback`. The client's secret goes in `FORGE_GOOGLE_CLIENT_SECRET`, never in the file.
2. **The owner.** `owners` is empty, since a subject at Google is known only once its person has signed in: they read it on their profile page. Until it is listed, the owner's API answers `403` to everyone and the token command refuses.

The rest of the section names the instance, the namespace `hyperfrontend` that repositories are created in, and `https://github.com` as the one origin it may contact for a mirror, with the credential it presents there.

## Environment

The variables this instance must be given:

| Variable                     | What it holds                                                                                                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                       | The port it listens on                                                                                                        |
| `FORGE_ORIGIN`               | Its public origin, as clone addresses and the sign-in's redirect write it                                                     |
| `FORGE_DATA_DIR`             | The absolute path of its data directory: a volume attached to this one instance                                               |
| `FORGE_SESSION_KEYS`         | The keys sessions are sealed under, `k1:<key>`, the key 32 bytes in base64url                                                 |
| `FORGE_GOOGLE_CLIENT_SECRET` | The secret of the Google client                                                                                               |
| `FORGE_GITHUB_TOKEN`         | A GitHub token that may write the contents and the workflows of the mirrored repository; not needed with `FORGE_OUTBOUND=off` |

And those it is deployed with by choice:

| Variable                   | What it sets                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `FORGE_BACKUP_S3_*`        | The bucket its backups go to; without one, or `FORGE_BACKUP_DIR`, it makes none and reports `backup-off` at start                    |
| `SHIELD_ORIGIN`            | The central shield, with `SHIELD_KEY`, this instance's key there; without both its exclusions stay in the process                    |
| `LOGS_ORIGIN`              | The log store, with `LOGS_KEY`, this instance's key there, 32 characters or more; without both its lines go to standard output alone |
| `FORGE_TRUSTED_PROXY_HOPS` | How many proxies stand in front of it: every limit and budget per address counts by the address this yields                          |

Started without a variable it requires, or with a malformed one, it names every variable at fault, starts nothing and exits with code 78. [The library's table](../../libs/forge/src/service/README.md#environment) holds every other variable, each with its default.

## Restoring a backup

```bash
node --import ./libs/workspace/src/hooks/index.ts apps/forge/src/bin/restore.ts --from=/mnt/backups --to=/data/restored
```

`--from` is a directory laid out as the keys of the backup store, which is what the provider's own tool downloads. `--to` is the data directory to create, absent or empty. Both are absolute paths. `--set=<id>` restores that set; without it, the newest complete one. The command checks every object, bundle and ref against the set, prints what it restored and exits with `0`, or prints the one reason it refused and exits with `1`.

- It runs from a clone of this repository with its packages installed, and a clone needs only Git and a bundle: on a machine with nothing, `git clone <bundle>` of this repository's bundle in the set is where to start.
- Run it as the user the service runs as, since Git refuses a repository another user owns.
- **Start a copy that does not replace the live instance with `FORGE_OUTBOUND=off`.** The restored database holds the live one's queued work, and a copy with its outbound work on would push to the live one's mirrors.

## A token without a sign-in

```bash
node --import ./libs/workspace/src/hooks/index.ts apps/forge/src/bin/token.ts \
  --data=/data --scopes=admin --days=1 --name=recovery
```

It writes a token of the first owner the settings list into the instance's database, beside the instance if it runs, and prints the token and nothing else: it is stored nowhere. `--scopes` takes `git:read`, `git:write` and `admin`, between commas; `--issuer` and `--subject` together name another owner. Run it as the user the service runs as. Whoever can run it can already write the data directory, so it grants nothing new.

Both commands are also the targets `restore` and `token` of this project. Run `token` as above all the same: the task runner writes lines of its own around a target's.

## Running it

The specs run an instance on its default stores, with a real Git client and the linter's parser:

```bash
npx hf run service-forge:test
```

The end-to-end suite builds the same sources sealed with a stand-in provider on the loopback interface, then pushes, clones, mirrors, reads the pages, restarts the instance on its data, backs it up and restores the backup with the command above:

```bash
npx hf run service-forge:e2e
```

## Deployment

It is not deployed yet: [`project.json`](project.json) names no deploy, so the pipeline builds and tests it and goes no further. Where it runs, it is one replica on one volume, started with `node dist/apps/forge/main.cjs` so that a terminate signal reaches the process, which needs 35 seconds to finish what is in flight. It sets its own umask, so what it writes is for its user alone.
