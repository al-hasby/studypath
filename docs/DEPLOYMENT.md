# Production deployment

StudyPath uses one Express process on the Raspberry Pi, a local SQLite database, the existing HTTPS tunnel, and the Vite frontend on Vercel. The browser calls Vercel's same-origin `/api` paths. Those paths rewrite to the HTTPS tunnel. Express listens only on Pi loopback.

## Prerequisites

- The Pi runs Debian 13 ARM64. Bootstrap installs Node.js 22.23.5 and pnpm 10.28.2 under `/opt/studypath/runtime`, verifying pinned SHA-256 hashes before installation. Node is isolated from the existing `/home/radit/.local/node` installation. Node 22.23.5 bundles SQLite 3.54.1 and the SQLite backup API.
- Use SSH as `radit`, verify the host key through a trusted channel, and enter the sudo password interactively. Bootstrap creates the non-login `studypath` service account. Neither script requires passwordless sudo. Keep private keys on the client.
- Reserve an HTTPS frontend origin and the HTTPS API tunnel origin. Point the existing Cloudflare Tunnel ingress at `http://127.0.0.1:3003`. The app binds only to `127.0.0.1`; it does not create or alter a tunnel. Set the Vercel project root to `frontend`, framework Vite, build `pnpm build`, output `dist`, Node 22.x. The frontend contains no production secrets.
- Initial bootstrap refuses to replace an existing environment file or a different systemd unit. It creates `/opt/studypath/backend/data` for the database, with private permissions. On repeat runs, inspect any existing environment file before proceeding.

## Server environment

Bootstrap creates `/etc/studypath.env` with owner root and mode 0600. It contains only the production values required by the backend; the app has no session secret setting. Optional AI credentials remain unset.

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3003
DATABASE_PATH=/opt/studypath/backend/data/studypath.sqlite
APP_ORIGIN=https://alotwunpad-nine.vercel.app
COOKIE_SECURE=true
SESSION_DAYS=7
```

Optional generator settings are `STUDYPATH_AI_ENDPOINT` (full HTTPS Chat Completions URL), `STUDYPATH_AI_MODEL`, and `STUDYPATH_AI_API_KEY`. All three enable the feature. Restart the StudyPath service to reload values. The provider receives the selected topic, subject, difficulty and question count, plus formatting instructions. Practice drafts must pass the existing preview/commit flow.

## Prepare and deploy

From PowerShell at the repository root, bootstrap the Pi once. These commands prompt for sudo on the Pi and do not change any other service:

```powershell
scp -P 22 scripts/bootstrap-pi.sh docs/studypath.service radit@192.168.1.24:/tmp/
ssh -t -p 22 radit@192.168.1.24 "sudo bash /tmp/bootstrap-pi.sh /tmp/studypath.service"
```

For application deployment, set `$ApiOrigin` to the existing Cloudflare Tunnel HTTPS origin. The frontend origin is already set below. Deployment prompts interactively for sudo on the Pi:

```powershell
$ApiOrigin = Read-Host 'Existing Cloudflare Tunnel HTTPS origin'
$FrontendOrigin = 'https://alotwunpad-nine.vercel.app'
$SshTarget = 'radit@192.168.1.24'
.\scripts\deploy.ps1 -ApiOrigin $ApiOrigin -FrontendOrigin $FrontendOrigin
.\scripts\deploy.ps1 -ApiOrigin $ApiOrigin -FrontendOrigin $FrontendOrigin -SshTarget $SshTarget -SshPort 22 -DeployBackend
```

Omit `-DeployBackend` to generate the Vercel rewrite after entering the Cloudflare origin. Commit `frontend/vercel.json` and deploy the Vercel project with root `frontend`, Node 22.x, build `pnpm build`, output `dist`. The backend command uploads source only, installs production dependencies as `studypath`, and stops only `studypath.service`. It backs up the live database, migrates a separate database copy, then atomically swaps the copy into place only after migration succeeds. If migration fails, the live database stays untouched. A failure before starting the new service restores the previous database, code link and unit. Backups remain under `/opt/studypath/backend/data/backups` with mode 0600.

After the service has attempted to start, a failed health check restores the old code and unit but retains the current database and pre-deployment backup to avoid discarding writes. Only restore the backup if you have confirmed no new writes need to be kept:

```sh
sudo systemctl stop studypath.service
sudo cp /opt/studypath/backend/data/backups/RELEASE_ID.sqlite /opt/studypath/backend/data/.restore.sqlite
sudo chown studypath:studypath /opt/studypath/backend/data/.restore.sqlite
sudo chmod 0600 /opt/studypath/backend/data/.restore.sqlite
sudo rm -f /opt/studypath/backend/data/studypath.sqlite-wal /opt/studypath/backend/data/studypath.sqlite-shm
sudo mv -f /opt/studypath/backend/data/.restore.sqlite /opt/studypath/backend/data/studypath.sqlite
sudo systemctl start studypath.service
```

After the first successful backend deployment, create the first account once. This prompts for username and password without placing the password in shell history:

```sh
sudo -u studypath env HOME=/opt/studypath/backend/data/.home DATABASE_PATH=/opt/studypath/backend/data/studypath.sqlite /opt/studypath/runtime/bin/node /opt/studypath/current/src/setup.js
```

Skip account setup on updates. If setup is interrupted, rerun it; it refuses to overwrite an existing account.

Prepare the Vercel rewrite locally with the real origins before deploying the frontend. This writes `frontend/vercel.json`; include that file in the Git deployment. Set Vercel's project root to `frontend`, Node 22.x, build `pnpm build`, output `dist`. Keep the API rewrite first. Vercel external rewrites forward same-origin browser requests to the tunnel. [Vercel rewrites](https://vercel.com/docs/routing/rewrites#rewrites-to-external-origins)

Verify `/api/health` through the public Vercel origin. Open a direct SPA path such as `/analitik`, sign in with the existing account, refresh, submit a write, and sign out. Check that the cookie is Secure, HttpOnly and SameSite=Lax and that protected API responses have `Cache-Control: no-store`. Keep SQLite backups private and copy them through SSH to an independent secure location periodically. Test restores on a separate directory. Restore into production only with the service stopped and with the current database saved first.
