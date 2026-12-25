# Forge instance

This repository's own Forge: bare Git repositories served over HTTPS, with pages to read them, tokens and sign-in, mirrors to and from other hosts, and backups that restore on an empty machine. It holds the first copy of this repository outside GitHub.

It is [`@hyperfrontend/forge/service`](../../libs/forge/src/service/README.md) with this repository's settings, and that README is where each route, limit and variable is explained. This service adds five things: the settings, [a look](src/look.ts) that gives its pages the project's colours, fonts and mark, [the conventions](src/conventions.ts) this repository writes its history by, so that its pages class a change by its commit type and order tags as versions, the linter's Markdown parser for the READMEs its pages show, and the shipping of its lines to the log store. The [`service`](../../libs/workspace/src/executors/service/README.md) executor builds it into one file that runs with `node` alone, and the same file is the module its README render worker is started on. It needs Node.js 24 and Git 2.32.0 or later.

## Before it can sign anyone in

The `immutable` section of [`service.config.ts`](service.config.ts) signs people in with the Google client of the project's account, whose redirect address is `<origin>/-/auth/google/callback`; each origin the instance is served on is added to the client as one more such address. The client's secret goes in `FORGE_GOOGLE_CLIENT_SECRET`, never in the file.

`owners` lists who may do everything on the instance: the owner's API answers them alone, and the token command writes a token of the first. Each is a subject at Google, which a person reads on their profile page once they have signed in. Adding one is a change of the settings, so a build and a deploy.

The rest of the section names the instance, the namespace `hyperfrontend` that repositories are created in, and `https://github.com` as the one origin it may contact for a mirror. It presents no credential there, which is all a pull mirror of a public repository needs; a push mirror needs a credential added to the settings, with its variable.

## Environment

The variables this instance must be given:

| Variable                     | What it holds                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------- |
| `PORT`                       | The port it listens on                                                          |
| `FORGE_ORIGIN`               | Its public origin, as clone addresses and the sign-in's redirect write it       |
| `FORGE_DATA_DIR`             | The absolute path of its data directory: a volume attached to this one instance |
| `FORGE_SESSION_KEYS`         | The keys sessions are sealed under, `k1:<key>`, the key 32 bytes in base64url   |
| `FORGE_GOOGLE_CLIENT_SECRET` | The secret of the Google client                                                 |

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

The instance is declared in [`.railway/railway.ts`](../../.railway/railway.ts) and named by `metadata.deploy` in [`project.json`](project.json). On `main` the pipeline deploys it after its own tasks have passed, whenever a change can alter its build.

- **One replica on one volume.** The volume `forge-data`, 5,000 MB (the largest Railway's Hobby plan allows), is mounted at `/data`, which `FORGE_DATA_DIR` names; the backup sets go to `/data/backups`. The settings keep 7 daily and 6 monthly sets, about 2.3 GB at this repository's size when it was sized.
- **Started by `tini -- node dist/apps/forge/main.cjs`.** tini is process 1 of the container: it reaps a Git process orphaned when a clone or a push is cut mid-transfer, which Node.js as process 1 never does, and passes the terminate signal on to the instance. The instance needs up to 30 seconds to finish what is in flight, and Railway waits 35 before it kills it. It sets its own umask, so what it writes is for its user alone.
- **0.5 vCPU and 2 GB.** Two transport and two page children, the service, the README worker and the background repack are counted at about 1,434 MiB together.
- **Git and tini in the image.** `RAILPACK_DEPLOY_APT_PACKAGES` adds both to the runtime image Railpack builds, which has neither, and the instance refuses to start without Git.
- **Outbound work on.** `FORGE_OUTBOUND=on`, written out: mirrors, webhooks and backup turns run, the first backup turn at start.
- **512 MiB without a credential:** a day to one address, an hour of one repository, and an hour from the whole instance. A full clone of this repository answers about 165 MiB, so each allows three, and egress stays under about 360 GiB a month.
- **A push of at most 285 seconds.** Railway's edge ends a request whose body has not finished uploading within 300 seconds, so `FORGE_PUSH_TIMEOUT` is just under it and a slow push is refused by the instance, in its own words.
- **A free-space floor of 1 GiB.** `FORGE_MIN_FREE_BYTES` is half its default: 13 backup sets and the repository leave about 2.2 GiB of the volume, which the default floor would nearly meet.

Three values are set by hand on Railway and kept by the declaration, never written in it: `FORGE_ORIGIN`, `FORGE_SESSION_KEYS` and `FORGE_GOOGLE_CLIENT_SECRET`. The origin exists only once Railway has given the service a domain. Until all three are set, each start names those missing, starts nothing and exits with code 78, and the pipeline's deploy task reports the deployment `FAILED`. Once they are set and the redirect address is on the Google client, redeploy `forge` with the `railway-redeploy` workflow. [`src/railway.spec.ts`](src/railway.spec.ts) checks that the declaration and those three values make an environment the instance boots with.
