# Railway configuration

This project defines its Railway infrastructure in code.

```txt
.railway/railway.ts
```

Use this file to describe the Railway project you want: services, databases, buckets, custom domains, replicas, groups, and environment variables.

## Common commands

Create the configuration files:

```bash
railway config init
```

Import an existing Railway project into code:

```bash
railway config pull
```

Preview what Railway would change:

```bash
railway config plan
```

Apply the planned changes:

```bash
railway config apply
```

## Notes

- `railway config plan` is safe and does not change Railway.
- `railway config apply` previews changes and asks before applying unless you pass `--yes`.
- Destructive changes in non-interactive or agent sessions require `railway config apply --confirm-destructive` after reviewing the plan.
- CI should pin a plan (`railway config plan --out railway-plan.json`) and apply that file on merge (`railway config apply --plan railway-plan.json --yes --confirm-destructive`) so the reviewed change set is what lands. On GitHub Actions, use https://github.com/railwayapp/config.
- Services already managed by `railway.json` must be migrated before `.railway/railway.ts` can manage them.
- Keep one `.railway` file for the whole project. A named `export const partial` (or `PARTIAL` / `const Partial`) is a last resort for separate repos that cannot share that file. Do not add it unless omit=delete across repos is a blocker.
- Use `replicas` for scaling; advanced placement can still specify region names.
- Use `group("Name", [resources])` to keep large projects organized on the Railway canvas.
- Secrets imported from Railway are rendered as `preserve()` so existing values are retained without writing secret values to source. Use `railway config pull --omit-preserved-variables` for a smaller import.

## Adding a private service

`shield` and `logs` are the models: no public domain, the private name Railway gives a service by default, which the other services reach at `http://<service>.railway.internal:8080`, and a key per caller. The file declares no `privateNetworkEndpoint` for them: Railway reads a default name back as no networking at all, so declared, it is planned and applied again on every provision, and each apply redeploys the service.

1. Declare the service with its volume, whose region and size are named, and each key it holds as `preserve()`. A key set by hand that this file does not name is planned for removal, which the provision step refuses, so a key is declared before it is set.
2. Give each caller the address and its key by reference, as `shieldOf` and `logsOf` do. A reference to a key not yet set reads as empty.
3. After the merge's deploy, generate each key with `openssl rand -base64 48` and set it on the service that holds it, and nowhere else. A caller reads its key at its next deploy, so redeploy the callers with the `railway-redeploy` workflow.

## Adding a service behind the gateway

The gateway holds the project's one custom domain for its services, `*.hyperfrontend.dev`, so every name under it reaches the gateway, which forwards a request by the host it names. A service behind the gateway has no public domain of its own, on Railway or at the registrar: its public name is a line in this file. The wildcard takes one of the two custom domains Railway's Hobby plan gives a service, however many services stand behind it.

1. Declare the service as a private one, above, with the gateway's key for it read by reference, `${{gateway.GATEWAY_KEY_<NAME>}}`.
2. Give the gateway `GATEWAY_ORIGIN_<NAME>`, the service's private address, `GATEWAY_HOST_<NAME>`, its name under `hyperfrontend.dev`, and `GATEWAY_KEY_<NAME>` as `preserve()`, and add the upstream to the gateway's code.
3. Before the merge, set the gateway's key for it: a service that requires the key does not start without it.
