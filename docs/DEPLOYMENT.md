# Production deployment

StudyPath uses one Express process on the Raspberry Pi, a local SQLite database, the existing HTTPS tunnel, and the Vite frontend on Vercel. The browser calls Vercel's same-origin `/api` paths. Those paths rewrite to the HTTPS tunnel. Express listens only on Pi loopback.

## Prerequisites

- The Pi has Node.js 22.23.5 and SQLite 3.54.1. The backend uses Node's built-in `node:sqlite`; Node 22.23.5 includes the SQLite backup API used for safe online backups. The deploy script requires exactly Node 22.23.5 at `/usr/bin/node`. Make `pnpm`, `curl`, `flock`, `runuser`, and standard systemd tools available to the deployment administrator.
- Use an SSH account already authorized to administer StudyPath. Verify the host key through a trusted channel before the first connection. The script expects key or agent authentication and existing noninteractive sudo access for the deployment command. Keep private keys on the client. The `studypath` service account has no interactive role.
- Reserve an HTTPS frontend origin and the HTTPS API tunnel origin. Point the existing Cloudflare Tunnel ingress at `http://127.0.0.1:3003`. The app binds only to `127.0.0.1`; it does not create or alter a tunnel. Set the Vercel project root to `frontend`, framework Vite, build `pnpm build`, output `dist`, Node 22.x. The frontend contains no production secrets.
- On first setup only, create the dedicated `studypath` user/group if absent, and a private data directory `/opt/studypath/backend/data` owned by that user. For an existing install, identify and preserve its actual SQLite database path, including WAL state. The script accepts an absolute database path inside that data directory. A different existing data layout needs review before running the installer.

## Server environment

Edit `/etc/studypath.env` on the Pi with owner root and mode 0600. Generate any secret values on the server or install them through an authorized private channel.

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3003
DATABASE_PATH=/opt/studypath/backend/data/studypath.sqlite
APP_ORIGIN=https://your-frontend-origin
COOKIE_SECURE=true
SESSION_DAYS=7
```

Optional generator settings are `STUDYPATH_AI_ENDPOINT` (full HTTPS Chat Completions URL), `STUDYPATH_AI_MODEL`, and `STUDYPATH_AI_API_KEY`. All three enable the feature. Restart the StudyPath service to reload values. The provider receives the selected topic, subject, difficulty and question count, plus formatting instructions. Practice drafts must pass the existing preview/commit flow.

## Prepare and deploy

Run PowerShell from the repository root when the Pi is reachable. Here `$ApiOrigin` is the public HTTPS Cloudflare Tunnel origin, `$FrontendOrigin` is the Vercel HTTPS origin, and `$SshTarget` is the authorized `user@host`.

```powershell
$ApiOrigin = Read-Host 'Cloudflare Tunnel HTTPS origin'
$FrontendOrigin = Read-Host 'Vercel HTTPS origin'
$SshTarget = Read-Host 'Pi SSH target (user@host)'
.\scripts\deploy.ps1 -ApiOrigin $ApiOrigin -FrontendOrigin $FrontendOrigin
.\scripts\deploy.ps1 -ApiOrigin $ApiOrigin -FrontendOrigin $FrontendOrigin -SshTarget $SshTarget -SshPort 22 -DeployBackend
```

Omit `-DeployBackend` for local Vercel config generation. `-SshPort` defaults to 22. The installer refuses incompatible existing rewrite configuration. It packages source and lockfiles only, uploads them using SCP, and runs the deployment over SSH. Before switching code it installs production dependencies into a fresh release, stops only `studypath.service`, and uses SQLite's backup API to capture the data under `backend/data/backups` with mode 0600. It checks the backup and applies incremental migrations as the service user. It then switches the release symlink, starts systemd, and checks `http://127.0.0.1:3003/api/health`. A failed startup restores the previous code and service unit if available. SQLite remains at its migrated schema and the backup is retained. Existing backups and releases remain available for manual retention management.

On a new database only, create the first account interactively as the service user with the correct `DATABASE_PATH` and `node /opt/studypath/current/src/setup.js`. The command prompts for a password. Skip account setup on updates.

Prepare the Vercel rewrite locally with the real origins before deploying the frontend. This writes `frontend/vercel.json`; include that file in the Git deployment. Set Vercel's project root to `frontend`, Node 22.x, build `pnpm build`, output `dist`. Keep the API rewrite first. Vercel external rewrites forward same-origin browser requests to the tunnel. [Vercel rewrites](https://vercel.com/docs/routing/rewrites#rewrites-to-external-origins)

Verify `/api/health` through the public Vercel origin. Open a direct SPA path such as `/analitik`, sign in with the existing account, refresh, submit a write, and sign out. Check that the cookie is Secure, HttpOnly and SameSite=Lax and that protected API responses have `Cache-Control: no-store`. Keep SQLite backups private and copy them through SSH to an independent secure location periodically. Test restores on a separate directory. Restore into production only with the service stopped and with the current database saved first.
