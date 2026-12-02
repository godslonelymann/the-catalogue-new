# Production

The live site is **https://the-catalogue-kappa.vercel.app**. Vercel serves the React app and forwards `/api/*` to the API on the EC2 server (`frontend/vercel.json`). The browser only talks to the Vercel address, so cookies and the same-origin check work.

```
 Browser ──> the-catalogue-kappa.vercel.app ─┬─ pages  ──> Vercel (frontend/, built by Vercel on every push to main)
                                             └─ /api/* ──> thecatalogue.duckdns.org ──> Caddy ──> uvicorn on 127.0.0.1:8000
                                                                                                      │
                                                                                     PostgreSQL 18, database "catalogue"
```

Pages on `thecatalogue.duckdns.org` (and the old `the-catalogue.duckdns.org`) redirect to Vercel. PulseGrid shares the EC2 server but has its own services and its own Caddy block.

Vercel project settings: Root Directory `frontend`, preset Vite, default build settings, Node.js 24. One environment variable: `PROXY_SECRET` (see Visitor IP). Never set `VITE_API_MODE` there.

## What runs

| Unit | What it does | When |
|---|---|---|
| `the-catalogue-api.service` | The FastAPI app, 2 workers | Always |
| `the-catalogue-refresh.timer` | Re-checks every monitored store, reads its products, records updates, then sends restock emails | Daily, 06:00 IST |
| `the-catalogue-send-alerts.timer` | Tries failed restock emails again | Hourly, at :30 |
| `the-catalogue-backup.timer` | `pg_dump` to `/var/backups/the-catalogue`, keeps 14 days | Daily, 03:00 IST |

Copies of these units are in `systemd/`. The Caddy block is in `Caddyfile.the-catalogue`. The old address `the-catalogue.duckdns.org` redirects to the new one.

## Settings

`/home/ubuntu/the-catalogue-new/.env` (mode `600`, not in git). `APP_BASE_URL` is the Vercel address: the API accepts changes only from it, and email links use it. The database passwords and app keys were generated on the server. Add these yourself:

- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `SMTP_USERNAME`, `SMTP_PASSWORD` (a Gmail app password), `EMAIL_FROM`

Then restart the API: `sudo systemctl restart the-catalogue-api`.

### Visitor IP

Vercel has no fixed IP addresses, so Caddy and the API cannot tell Vercel from a direct caller. `frontend/middleware.ts` runs on Vercel and adds `X-Proxy-Secret` to every `/api` request. When it matches `PROXY_SECRET` in the `.env`, the API uses Vercel's `X-Real-Ip` as the visitor IP (`backend/app/proxy.py`). Rate limits, the sessions list, and the API log then show the visitor, not Vercel.

- Vercel: Settings > Environment Variables > `PROXY_SECRET` (Production), the same value as on the server. Redeploy after you change it.
- To change the secret, change it on the server first, then on Vercel. Between the two steps, the API sees Vercel IPs, as before.
- Caddy removes `X-Proxy-Secret` from its access log.

Google Cloud Console, for the OAuth client:

- Authorized redirect URI: `https://the-catalogue-kappa.vercel.app/api/auth/google/callback`
- Authorized JavaScript origin: `https://the-catalogue-kappa.vercel.app`

## Database

| Role | Used by | Can do |
|---|---|---|
| `catalogue_owner` | Migrations (`MIGRATION_DATABASE_URL`) | Owns the tables |
| `catalogue_api` | The API and the jobs (`DATABASE_URL`) | Read, insert, update, delete rows. No table changes. |

## Update the live site

Push to `main`. Vercel rebuilds the frontend on its own. For backend changes, also run this on the server:

```bash
~/the-catalogue-new/deploy/deploy.sh
```

It backs up the database, pulls, installs, migrates, builds, publishes, and restarts the API. (It also rebuilds the copy of the frontend on the server. That copy is not used while pages redirect to Vercel.)

## Useful commands

```bash
systemctl status the-catalogue-api
journalctl -u the-catalogue-api -n 100
systemctl list-timers 'the-catalogue-*'
sudo systemctl start the-catalogue-refresh.service    # refresh now
journalctl -u the-catalogue-refresh -n 50             # last refresh log
sudo ls -l /var/backups/the-catalogue
```

Restore a backup (stops the API first):

```bash
sudo systemctl stop the-catalogue-api
sudo -u postgres pg_restore --clean --if-exists -d catalogue /var/backups/the-catalogue/catalogue-YYYYMMDD.dump
sudo systemctl start the-catalogue-api
```

Backups are on the same disk as the database. Copy them off the server now and then, for example with `scp`.
