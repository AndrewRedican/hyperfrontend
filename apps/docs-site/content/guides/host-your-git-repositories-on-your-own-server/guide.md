# How to host your Git repositories on your own server

You will run your own Git host at an address like `https://git.acme.example`: people sign in with an account they already have, `git clone` and `git push` work as they do anywhere else, and every repository is backed up each day. Your code then lives on a machine you control, whatever happens to anybody else's.

[`@hyperfrontend/forge`](/docs/libraries/forge) is one Node.js process and one directory. These steps set it up on a Linux server with [systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) to keep it running and [Caddy](https://caddyserver.com/docs/) for HTTPS, with Google for sign-in. Any other OpenID Connect provider works the same way.

The links marked "example" lead to the Forge instance that holds this project's own repository, and the platform file that deploys it.

## 1. Install it

Create a user for it, a directory for its settings, and the install. The linter renders the READMEs on its pages:

```bash
sudo useradd --system --shell /usr/sbin/nologin forge
sudo mkdir -p /opt/forge /etc/forge
cd /opt/forge
sudo npm init -y
sudo npm install @hyperfrontend/forge @hyperfrontend/linter
```

## 2. Register it with your sign-in provider

In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create an OAuth client of the type "Web application" with this redirect address, and keep its id and its secret for the next two steps:

```text
https://git.acme.example/-/auth/google/callback
```

The word `google` in it is the provider's `name` in the settings below. The two must match.

## 3. Write the settings

Save this as `/etc/forge/forge.json`. [`namespaces`](/docs/libraries/forge/service#api-ForgeSettings) are the first part of every repository's address, such as `acme` in `acme/app`. Leave `owners` empty for now:

```json
{
  "schema": 1,
  "site": { "name": "Acme Git" },
  "owners": [],
  "namespaces": ["acme"],
  "signIn": [
    {
      "name": "google",
      "label": "Google",
      "issuer": "https://accounts.google.com",
      "clientId": "your-client-id",
      "scopes": ["openid", "email"],
      "variable": "FORGE_GOOGLE_CLIENT_SECRET"
    }
  ],
  "outbound": [],
  "credentials": [],
  "hookSecrets": []
}
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/forge/service.config.ts#L14-L44)

No secret goes in this file. It names the variable that holds one.

## 4. Write the environment

Make a key for the session cookies:

```bash
echo "k1:$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
```

Put it in `/etc/forge/forge.env` with the rest, and let root alone read the file (`sudo chmod 600 /etc/forge/forge.env`):

```ini
HOST=127.0.0.1
PORT=8080
FORGE_ORIGIN=https://git.acme.example
FORGE_DATA_DIR=/var/lib/forge
FORGE_TRUSTED_PROXY_HOPS=1
FORGE_SESSION_KEYS=k1:the-key-you-made
FORGE_GOOGLE_CLIENT_SECRET=your-client-secret
FORGE_BACKUP_DIR=/mnt/backups/forge
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.railway/railway.ts#L359-L386)

Keep `HOST` and `FORGE_TRUSTED_PROXY_HOPS` together: the first lets only the proxy on this machine reach the port, and the second believes what that proxy says about who is calling.

Make the backup directory, on another disk than the data, and give it to the `forge` user. To back up to an S3-compatible bucket instead, set the [`FORGE_BACKUP_S3_` variables](/docs/libraries/forge/service#environment).

## 5. Start it with the machine

Save this as `/etc/systemd/system/forge.service`:

```ini
[Unit]
Description=Forge
After=network-online.target
Wants=network-online.target

[Service]
User=forge
UMask=0077
StateDirectory=forge
StateDirectoryMode=0700
EnvironmentFile=/etc/forge/forge.env
ExecStart=/usr/bin/node /opt/forge/node_modules/@hyperfrontend/forge/bin/forge.mjs serve --settings /etc/forge/forge.json
KillMode=mixed
TimeoutStopSec=35
Restart=on-failure
RestartPreventExitStatus=78

[Install]
WantedBy=multi-user.target
```

`StateDirectory` creates `/var/lib/forge`. The two lines after `ExecStart` let a push in progress finish before a stop. Exit code 78 means the settings or a variable are wrong, so starting again would not help.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now forge
journalctl -u forge -n 20
```

The log ends with `started port=8080`. If something is missing, it names each setting or variable at fault instead.

## 6. Put HTTPS in front

Point the domain at the server, and give Caddy two lines. It obtains the certificate itself:

```text
git.acme.example {
  reverse_proxy 127.0.0.1:8080
}
```

With nginx, copy the [location block of the service manual](/docs/libraries/forge/service#what-a-host-provides): its defaults refuse a large push.

## 7. Make yourself the owner

Open `https://git.acme.example`, sign in, and read the subject on your profile at `/-/profile`. Name yourself in `/etc/forge/forge.json`:

```json
"owners": [{ "issuer": "https://accounts.google.com", "subject": "the-subject-you-read" }],
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/forge/service.config.ts#L26-L28)

Then run `sudo systemctl restart forge`. An owner creates repositories and decides who may use them. Everyone else who signs in sees the public ones and those you add them to.

## 8. Create a repository and push to it

On your profile page, make two tokens: one with the scope `admin` to manage repositories, and one with the scope `write` to push. Each is shown once. On your own machine, create a repository with the first:

```bash
export FORGE=https://git.acme.example ADMIN=the-admin-token
curl -X PUT "$FORGE/-/api/v0/repositories/acme/app" \
  -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' \
  -d '{ "visibility": "private", "defaultBranch": "main" }'
```

Then push an existing project. Git asks for a user name, which can be anything, and a password, which is the `write` token:

```bash
git remote add forge https://git.acme.example/acme/app.git
git push forge --all
git push forge --tags
```

## 9. Let a colleague in

Once they have signed in, ask for the profile id on their `/-/profile` page, and add them as a reader or a writer:

```bash
curl -X PUT "$FORGE/-/api/v0/repositories/acme/app/collaborators/their-profile-id" \
  -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' \
  -d '{ "access": "write" }'
```

They make their own token and push with it.

## 10. Review changes as pull requests on GitHub, if you want to

Forge holds branches; pull requests and CI stay on GitHub. Mirror the repository to GitHub with a mirror that pushes, as [How to mirror a repository with GitHub](/docs/guides/mirror-a-repository-with-github) shows, and let [`hf push`](/docs/guides/open-a-pull-request-when-you-push) open each branch's pull request there, as that guide's last step does.

## Check it worked

Clone the repository into a new directory with your `write` token, and ask the instance how it is:

```bash
git clone https://git.acme.example/acme/app.git app-check
curl -H "authorization: Bearer $ADMIN" "$FORGE/-/api/v0/status"
```

The clone holds your branches and tags, `https://git.acme.example/acme/app` shows the files once you are signed in, and a private window shows nothing there at all. After the first day, look in the backup directory, then [restore it into an empty directory](/docs/libraries/forge/service#restoring) once. A backup you have restored is one you can count on.
