import { defineRailway, github, preserve, project, service, volume } from 'railway/iac'

export default defineRailway(() => {
  // why: the pipeline's provision task applies this file to production before any deploy of a main run (tools/pipeline/scripts/railway-provision.mjs); a destructive change is left to an apply by hand
  // why: the owned pipeline deploys each demo itself, from the commit it checked, once the demo's own tasks have passed (tools/pipeline/scripts/railway-deploy.mjs); Wait for CI stays off so that deploy never waits on the check suite of the run requesting it
  const hyperfrontend = github('AndrewRedican/hyperfrontend', { checkSuites: false, rootDirectory: '/' })
  // why: a push trigger cannot be switched off in the file, so every service watches a path no commit touches and Railway never queues a build of its own
  const pipelineOwned = ['/.railway/pipeline-deploys/**']
  // why: each build command installs with `npm i`, never `npm ci`: Railpack mounts its build cache on node_modules/.cache, and `npm ci` first deletes everything under node_modules, which fails on a mount point

  const koiVue = service('koi-vue', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-vue',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-vue --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    networking: { privateNetworkEndpoint: 'exquisite-caring' },
  })
  const koiPond = service('koi-pond', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-pond,demo-koi-fish-*',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
  })
  const heartbeat = service('heartbeat', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-heartbeat',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/heartbeat/app --host 0.0.0.0',
    healthcheck: '/',
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } }, preDeployCommand: [] },
  })
  const koiAngular = service('koi-angular', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-angular',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-angular --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
  })
  const koiSolid = service('koi-solid', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-solid',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-solid --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    networking: { privateNetworkEndpoint: 'diplomatic-radiance' },
  })
  const koiLit = service('koi-lit', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-lit',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-lit --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    networking: { privateNetworkEndpoint: 'striking-kindness' },
  })
  const koiPreact = service('koi-preact', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-preact',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-preact --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    networking: { privateNetworkEndpoint: 'pure-presence' },
  })
  const clock = service('clock', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-clock',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/clock/app --host 0.0.0.0',
    healthcheck: '/',
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } }, preDeployCommand: [] },
    networking: { privateNetworkEndpoint: 'demo-clock' },
  })
  const koiSvelte = service('koi-svelte', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-svelte',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-svelte --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    networking: { privateNetworkEndpoint: 'peaceful-flow' },
  })
  const koiReact = service('koi-react', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-react',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-react --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
    networking: { privateNetworkEndpoint: 'remarkable-amazement' },
  })
  const koiVanilla = service('koi-vanilla', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-vanilla',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-vanilla --host 0.0.0.0',
    healthcheck: '/',
    deploy: { limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    cdn: { enabled: true, purgeOnDeploy: 'html' },
    replicas: { 'europe-west4-drams3a': 1 },
  })

  // why: Railway gives a volume a region and a size when it creates one, and a volume this file leaves without them is planned to have both cleared, which the provision step refuses as destructive; so each volume names the values Railway holds
  const volumeSettings = { region: 'europe-west4-drams3a', sizeMB: 5000 }

  // why: every service reaches the shield over the private network, and its key there is the shield's own variable, referenced so the secret lives in one place; a reference to a variable not yet set reads as empty, which leaves the service on a shield of its own
  const shieldOf = (variable: string): Record<string, string> => ({
    SHIELD_ORIGIN: 'http://shield.railway.internal:8080',
    SHIELD_KEY: `\${{shield.${variable}}}`,
  })

  // why: every service sends its lines to the log service over the private network, under a key that is the log service's own variable, referenced so the secret lives in one place; while it reads as empty the service writes to its standard output alone
  const logsOf = (variable: string): Record<string, string> => ({
    LOGS_ORIGIN: 'http://logs.railway.internal:8080',
    LOGS_KEY: `\${{logs.${variable}}}`,
  })

  // why: the download history, the facts and the size reports are one SQLite file and a directory of blobs that must outlive every deploy, and a built service refuses to boot beside files its build did not write, so both live on a volume of their own
  const statisticsData = volume('statistics-data', volumeSettings)
  const statistics = service('statistics', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-statistics',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/statistics/main.cjs',
    // why: the readiness probe asks the store, so a deploy is not taken until the file on the volume is open and read, which takes a moment and waits on nothing outside
    healthcheck: '/readyz',
    env: {
      STATISTICS_DATA_DIR: '/data',
      STATISTICS_ALLOWED_ORIGINS: 'https://www.hyperfrontend.dev',
      // why: the token is set in the dashboard and never written here, and a variable this file does not name would be planned for removal, which the provision step refuses
      STATISTICS_REPOSITORY_TOKEN: preserve(),
      // why: the service refuses a request without the gateway's key, which is the gateway's own variable, referenced so the secret lives in one place
      STATISTICS_GATEWAY_KEY: '${{gateway.GATEWAY_KEY_STATISTICS}}',
      ...shieldOf('SHIELD_KEY_STATISTICS'),
      ...logsOf('LOGS_KEY_STATISTICS'),
    },
    volumeMounts: { '/data': statisticsData },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    // why: the gateway reaches the service on the private network at `statistics.railway.internal`, the name Railway gives a service by default, left undeclared as the shield's is
    // why: a volume belongs to one deployment at a time, so a second replica is never added
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the run state is one SQLite file that must outlive every deploy, and a built service refuses to boot beside files its build did not write, so the file lives on a volume of its own
  const runStateData = volume('run-state-data', volumeSettings)
  const runState = service('run-state', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-run-state',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/run-state/main.cjs',
    // why: the readiness probe asks the store, so a deploy is not taken until the file on the volume is open, which takes a moment and waits on nothing outside
    healthcheck: '/readyz',
    env: {
      RUN_STATE_DATA_DIR: '/data',
      RUN_STATE_ALLOWED_ORIGINS: 'https://www.hyperfrontend.dev',
      // why: the webhook's secret is set on Railway once the webhook is made on the host, and never written here; a variable this file does not name would be planned for removal, which the provision step refuses
      RUN_STATE_GITHUB_WEBHOOK_SECRET: preserve(),
      // why: the service refuses a request without the gateway's key, which is the gateway's own variable, referenced so the secret lives in one place
      RUN_STATE_GATEWAY_KEY: '${{gateway.GATEWAY_KEY_RUN_STATE}}',
      ...shieldOf('SHIELD_KEY_RUN_STATE'),
      ...logsOf('LOGS_KEY_RUN_STATE'),
    },
    volumeMounts: { '/data': runStateData },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    // why: the gateway reaches the service on the private network at `run-state.railway.internal`, the name Railway gives a service by default, left undeclared as the shield's is
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the ratings and reports are one SQLite file that must outlive every deploy, and a built service refuses to boot beside files its build did not write, so the file lives on a volume of its own; it is not copied, so a deletion lives on nowhere
  const feedbackData = volume('feedback-data', volumeSettings)
  const feedback = service('feedback', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-feedback',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/feedback/main.cjs',
    // why: the readiness probe asks the store, so a deploy is not taken until the file on the volume is open, which takes a moment and waits on nothing outside
    healthcheck: '/readyz',
    env: {
      FEEDBACK_DATA_DIR: '/data',
      FEEDBACK_ALLOWED_ORIGINS: 'https://www.hyperfrontend.dev',
      // why: the service refuses a request without the gateway's key, which is the gateway's own variable, referenced so the secret lives in one place
      FEEDBACK_GATEWAY_KEY: '${{gateway.GATEWAY_KEY_FEEDBACK}}',
      // why: the operator's key is set by hand and never written here, and a variable this file does not name would be planned for removal, which the provision step refuses
      FEEDBACK_OPERATOR_KEY: preserve(),
      ...shieldOf('SHIELD_KEY_FEEDBACK'),
      ...logsOf('LOGS_KEY_FEEDBACK'),
    },
    volumeMounts: { '/data': feedbackData },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    // why: the gateway reaches the service on the private network at `feedback.railway.internal`, the name Railway gives a service by default, left undeclared as the shield's is
    // why: one SQLite file belongs to one process, so a second replica is never added
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the releases are one SQLite file and a directory of blobs that must outlive every deploy, and a built service refuses to boot beside files its build did not write, so both live on a volume of their own
  const artifactHostData = volume('artifact-host-data', volumeSettings)
  const artifactHost = service('artifact-host', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-artifact-host',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/artifact-host/main.cjs',
    // why: the readiness probe asks the store, so a deploy is not taken until the file on the volume is open, which takes a moment and waits on nothing outside
    healthcheck: '/readyz',
    env: {
      ARTIFACT_HOST_DATA_DIR: '/data',
      // why: the service holds its public name itself, added by hand as a custom domain cannot be declared here, and the edge hands it an X-Forwarded-For of exactly the client and the edge's own address, so requests are counted by the client only two hops back
      ARTIFACT_HOST_TRUSTED_PROXY_HOPS: '2',
      // why: egress is billed and nothing stands in front of the service to bound it; the three shells the docs site installs weigh 428 KB together, so 128 MiB lets the whole service answer some three hundred installs an hour and 32 MiB one address some seventy-eight a day, and four addresses must each give up their day to spend one hour of the service. Neither number is measured yet: no reader came before the docs site's lock named the host
      ARTIFACT_HOST_BYTES_PER_HOUR: '134217728',
      ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY: '33554432',
      ...shieldOf('SHIELD_KEY_ARTIFACT_HOST'),
      ...logsOf('LOGS_KEY_ARTIFACT_HOST'),
    },
    volumeMounts: { '/data': artifactHostData },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    // why: no `cdn`: a release published a moment after it was first asked for must not be answered by an edge's kept 404, and a private release's answers are its caller's alone
    // why: one SQLite file, one blob directory and one publish slot belong to one process, so a second replica is never added
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the exclusions, the allowances, GitHub's kin ranges and the record of every decision are one SQLite file that must outlive every deploy, so it lives on a volume of its own
  const shieldData = volume('shield-data', volumeSettings)
  const shield = service('shield', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-shield',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/shield/main.cjs',
    // why: the readiness probe asks the store, so a deploy is not taken until the file on the volume is open
    healthcheck: '/readyz',
    env: {
      SHIELD_DATA_DIR: '/data',
      // why: the keys and the platform token are set by hand and never written here, and a variable this file does not name would be planned for removal, which the provision step refuses
      SHIELD_KEY_STATISTICS: preserve(),
      SHIELD_KEY_RUN_STATE: preserve(),
      SHIELD_KEY_ARTIFACT_HOST: preserve(),
      SHIELD_KEY_FORGE: preserve(),
      SHIELD_KEY_GATEWAY: preserve(),
      SHIELD_KEY_FEEDBACK: preserve(),
      SHIELD_KEY_OPERATOR: preserve(),
      SHIELD_RAILWAY_PROJECT_TOKEN: preserve(),
      ...logsOf('LOGS_KEY_SHIELD'),
    },
    volumeMounts: { '/data': shieldData },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    // why: the shield has no public domain: only the services of this project reach it on the private network, at `shield.railway.internal`, the name Railway gives a service by default; declared, a default name never settles, since Railway reads it back as no networking at all and every provision applies it again, which redeploys the service
    // why: one SQLite file belongs to one process, so a second replica is never added
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the lines of a week are one SQLite file that must outlive every deploy, so it lives on a volume of its own
  const logsData = volume('logs-data', volumeSettings)
  const logs = service('logs', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-logs',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/logs/main.cjs',
    // why: the readiness probe asks the store, so a deploy is not taken until the file on the volume is open
    healthcheck: '/readyz',
    env: {
      LOGS_DATA_DIR: '/data',
      // why: the keys are set by hand and never written here, and a variable this file does not name would be planned for removal, which the provision step refuses
      LOGS_KEY_STATISTICS: preserve(),
      LOGS_KEY_RUN_STATE: preserve(),
      LOGS_KEY_ARTIFACT_HOST: preserve(),
      LOGS_KEY_SHIELD: preserve(),
      LOGS_KEY_FORGE: preserve(),
      LOGS_KEY_GATEWAY: preserve(),
      LOGS_KEY_FEEDBACK: preserve(),
      LOGS_KEY_OPERATOR: preserve(),
    },
    volumeMounts: { '/data': logsData },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 500000000 } } },
    // why: the lines hold the addresses and paths of clients, so the service has no public domain: only the services of this project reach it on the private network, at `logs.railway.internal`, the name Railway gives a service by default, left undeclared as the shield's is
    // why: one SQLite file belongs to one process, so a second replica is never added
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the repositories, the database and the backup sets must outlive every deploy, so they live on a volume of their own; the plan caps a volume at 5,000 MB, so the instance's settings keep 13 backup sets, about 2.3 GB at 176 MB a set of this repository when it was sized
  const forgeData = volume('forge-data', volumeSettings)
  const forge = service('forge', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-forge',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a clone or push cut mid-transfer orphans a Git process to process 1, and Node.js as process 1 waits for none: three cut clones left three dead processes on 2026-12-25, and at the container's limit of 1,000 no Git child starts until a deploy. tini is process 1 instead: it reaps them and passes the platform's terminate signal on to node, so the instance still drains before it exits
    start: 'tini -- node dist/apps/forge/main.cjs',
    // why: the readiness probe answers once the stores on the volume are open and Git has answered, so a deploy is not taken before the instance can serve
    healthcheck: '/readyz',
    env: {
      FORGE_DATA_DIR: '/data',
      // why: the sets go to a directory on the instance's own volume, which covers a bad push, a deletion or a corrupt store, not the loss of the host
      FORGE_BACKUP_DIR: '/data/backups',
      // why: the edge hands the service an X-Forwarded-For of exactly the client and the edge's own address, so every limit counts by the client only two hops back
      FORGE_TRUSTED_PROXY_HOPS: '2',
      // why: the instance has passed the probe of the host's edge, so its mirror, webhook and backup turns run; written out because a variable this file stops naming would be planned for removal, which the provision step refuses
      FORGE_OUTBOUND: 'on',
      // why: egress is billed, and a full clone of this repository answers about 165 MiB; 512 MiB lets one address take three full clones a day, one repository three an hour and the whole instance three an hour without a credential, at most about 360 GiB a month
      FORGE_ANONYMOUS_BYTES_PER_DAY: '536870912',
      FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: '536870912',
      FORGE_ANONYMOUS_BYTES_PER_HOUR: '536870912',
      // why: the volume gives 4.49 GiB, and 13 backup sets with the repository leave 2.19 of it; under the default floor of 2 GiB a backup turn needs 2.16, so 1 GiB keeps the turns running as the sets fill
      FORGE_MIN_FREE_BYTES: '1073741824',
      // why: Railway's edge ends a request whose body has not finished uploading within 300 seconds, with a 502; just under it a slow push is refused by the instance, in its own words
      FORGE_PUSH_TIMEOUT: '285s',
      // why: two transport and two page children, the fewest the service takes, keep its memory near 1.4 GB at the default object bound instead of 2.2 GB, so the container's ceiling can be 2 GB
      FORGE_GIT_CHILDREN: '2',
      FORGE_BROWSE_CHILDREN: '2',
      // why: the instance runs `git --version` at start and refuses to start without Git, and the start command runs under tini; Railpack's runtime image has neither; `...` keeps the packages Railpack adds for Node.js
      RAILPACK_DEPLOY_APT_PACKAGES: '... git tini',
      // why: the origin exists only once Railway has given the service a domain, and the session keys and the Google client's secret are set by hand and never written here; a variable this file does not name would be planned for removal, which the provision step refuses
      FORGE_ORIGIN: preserve(),
      FORGE_SESSION_KEYS: preserve(),
      FORGE_GOOGLE_CLIENT_SECRET: preserve(),
      ...shieldOf('SHIELD_KEY_FORGE'),
      ...logsOf('LOGS_KEY_FORGE'),
    },
    volumeMounts: { '/data': forgeData },
    // why: Forge takes up to 30 seconds to stop, and Railway kills the process 10 seconds after the terminate signal when this is left unset; 35 leaves the stop its room. Two transport and two page children, the service, the README worker and the background repack are counted at about 1,434 MiB together, hence 2 GB; Railway bills what is used, so the ceiling bounds what a flood can cost
    deploy: { drainingSeconds: 35, limitOverride: { containers: { cpu: 0.5, memoryBytes: 2000000000 } } },
    // why: the data directory's lease admits one process at a time, so a second replica is never added
    replicas: { 'europe-west4-drams3a': 1 },
  })
  const gateway = service('gateway', {
    source: hyperfrontend,
    build: {
      buildCommand: 'npm i && npx hf run-many -t build -p service-gateway',
      buildEnvironment: 'V3',
      builder: 'RAILPACK',
      watchPatterns: pipelineOwned,
    },
    // why: a built service is started by node itself, so the platform's terminate signal reaches the process and it drains before it exits
    start: 'node dist/apps/gateway/main.cjs',
    // why: the gateway keeps nothing and asks nothing of the services behind it to be ready, so a deploy is taken once it listens
    healthcheck: '/readyz',
    env: {
      // why: the edge hands the gateway an X-Forwarded-For of exactly the client and the edge's own address, so the client is read two hops back
      GATEWAY_TRUSTED_PROXY_HOPS: '2',
      // why: each upstream is reached over the private network at the name Railway gives a service by default, and is told apart by the public name a request was sent to
      GATEWAY_ORIGIN_RUN_STATE: 'http://run-state.railway.internal:8080',
      GATEWAY_HOST_RUN_STATE: 'runs.hyperfrontend.dev',
      GATEWAY_ORIGIN_STATISTICS: 'http://statistics.railway.internal:8080',
      GATEWAY_HOST_STATISTICS: 'stats.hyperfrontend.dev',
      GATEWAY_ORIGIN_FEEDBACK: 'http://feedback.railway.internal:8080',
      GATEWAY_HOST_FEEDBACK: 'feedback.hyperfrontend.dev',
      // why: the keys the upstreams know the gateway by are set by hand and never written here, and a variable this file does not name would be planned for removal, which the provision step refuses
      GATEWAY_KEY_RUN_STATE: preserve(),
      GATEWAY_KEY_STATISTICS: preserve(),
      GATEWAY_KEY_FEEDBACK: preserve(),
      ...shieldOf('SHIELD_KEY_GATEWAY'),
      ...logsOf('LOGS_KEY_GATEWAY'),
    },
    // why: left unset, Railway kills the process 10 seconds after the terminate signal, and the runner's stop may take 15 with 2 more to flush its output; 20 leaves that room
    deploy: { drainingSeconds: 20, limitOverride: { containers: { cpu: 0.5, memoryBytes: 256000000 } } },
    // why: no `cdn`, unlike the demos: Railway's CDN keeps one copy of a URL and answers every origin with it, whatever `Vary: Origin` says, and the services grant origins by list, so a page of the site would be handed an answer granted to another origin or to none and its browser would refuse it
    // why: the count of each address's requests is kept in the process's memory, so a second replica would double what one address may send
    replicas: { 'europe-west4-drams3a': 1 },
  })
  // why: the docs site is a Website: files Railway's edge serves, which the pipeline's main run builds and pushes itself (tools/pipeline/scripts/railway-deploy.mjs), so the service states no `source` and no `build`, and no commit is ever built for it
  // why: no `start` and no `healthcheck`, since no process runs, and no `deploy`, since there is no container to limit or to drain
  // why: no `cdn`: a service declared with one and no domain fails the apply that creates it, and the edge serves a Website whatever this file says; the first provision after the service became a Website plans `cdn.enabled: true → null` once, which changes nothing it serves
  // why: the `railway` package has no word for a Website, so this file cannot say it is one: a service made again from the file alone is an ordinary one, serving the pushed files from a container, until `serviceKindUpdate` makes it a Website by hand
  const docsSite = service('docs-site', {
    replicas: { 'europe-west4-drams3a': 1 },
  })
  return project('hyperfrontend', {
    resources: [
      koiVue,
      koiPond,
      heartbeat,
      koiAngular,
      koiSolid,
      koiLit,
      koiPreact,
      clock,
      koiSvelte,
      koiReact,
      koiVanilla,
      statisticsData,
      statistics,
      runStateData,
      runState,
      feedbackData,
      feedback,
      artifactHostData,
      artifactHost,
      shieldData,
      shield,
      logsData,
      logs,
      forgeData,
      forge,
      gateway,
      docsSite,
    ],
  })
})
