# Audit report: The Catalogue — user flow, start to end

Audit date: 2026-12-05. The audit was read-only. No fix was applied.

## 1. Project data

| Item | Value |
|---|---|
| Name | The Catalogue (`the-catalogue-new`) |
| Function | Users monitor up to 10 Shopify brands, browse their catalogues, see price and stock changes, and get one restock email for an exact size. |
| Stack | Frontend: React 19, TypeScript 7, Vite 8, React Router 8, Tailwind 4, shadcn/Radix (on Vercel). Backend: FastAPI, SQLAlchemy 2, Alembic, PyJWT, Argon2, PyOTP, Authlib (Python 3.13). Pipeline: standard-library Python. Database: PostgreSQL 18. Proxy: Caddy. |
| Git remote | `https://github.com/godslonelymann/the-catalogue-new.git` |
| Local commit | `1e91ae6` (branch `dashboard-redesign`, same as `origin/main`) |
| Server path | `/home/ubuntu/the-catalogue-new` (branch `main`, commit `4f59235`) |
| Run method | systemd `the-catalogue-api.service`: uvicorn, 2 workers. Timers: `the-catalogue-refresh` (06:00 IST), `the-catalogue-send-alerts` (hourly :30), `the-catalogue-backup` (03:00 IST). |
| Port | API on `127.0.0.1:8000`. Caddy on `:80` and `:443`. |
| Live URL | `https://the-catalogue-kappa.vercel.app` (pages on Vercel; `/api/*` → `https://thecatalogue.duckdns.org` → Caddy → `127.0.0.1:8000`) |

## 2. Summary

**Status: Partially working.**

The live site, the API, the daily refresh, the alert job and the backups operate. The live public flow and all API protections passed. But two steps of the flow have dead ends, and the signed-in flow could not be tested on the live site (see Assumption A1).

The 3 most important problems:

1. **P1 (High): An expired or revoked session gives a dead end.** Each signed-in page shows "Sign in to continue." with a Retry button that cannot succeed. The app does not send the user to the sign-in page.
2. **P2 (Medium): The "Forgot password" form fails silently.** On a rate limit (429) or a network error, the user sees no message.
3. **P3 (Medium): "Add a store" can wait up to 45 seconds in one request.** The live log shows one request of 45.1 s. This is near or above typical proxy time limits.

## 3. User flow map

Legend: ✅ works · ⚠️ works with a problem, or not fully tested · ❌ fails

| # | Step | Page / route | API call | Local (e2e, fake API) | Live | Status |
|---|---|---|---|---|---|---|
| 1 | Landing | `/` | — | pass | 200, 0.62 s | ✅ |
| 2 | Sign up (request link) | `/signup` | `POST /api/auth/signup` | pass | page 200. POST not sent (it sends an email) | ⚠️ |
| 3 | Link sent | `/signup/sent` | — | pass | 200 | ✅ |
| 4 | Set password from link | `/verify-email?token=` | `POST /api/auth/signup/complete` | pass | Without a token, the page says "Your email is confirmed". The API then returns "Check the form and try again." (P4) | ⚠️ |
| 5 | Sign in (email or Google) | `/login` | `POST /api/auth/sign-in`, `GET /api/auth/google/start` | pass | CSRF 403 and validation 422 are correct. Real sign-in not tested (A1) | ⚠️ |
| 6 | Two-factor | `/two-factor` | `POST /api/auth/two-factor` | pass | page 200. Google + 2FA ignores `return_to` (P6) | ⚠️ |
| 7 | Session check and renewal | all dashboard routes | `GET /api/me`, `POST /api/auth/refresh` | pass | 401 correct. Signed-out visitors go to `/login`. A session that ends during use gives a dead end (P1) | ❌ |
| 8 | My Stores | `/stores` | `GET /api/stores` | pass | 401 without a session (correct) | ✅ |
| 9 | Add a store | dialog | `POST /api/stores` | pass | Log: 5 × 502 `check_failed`, one request of 45.1 s (P3) | ⚠️ |
| 10 | Store catalogue | `/stores/:id` | `GET …/products`, `GET …/checks` | pass | 401 without a session (correct). An incorrect ID shows a wrong message (P5) | ⚠️ |
| 11 | Product, alert, save | `/stores/:id/products/:pid` | `GET …/products/:pid`, `POST /api/alerts`, `PUT /api/wishlist/:pid` | pass | 401 without a session (correct) | ✅ |
| 12 | Updates | `/updates` | `GET /api/updates` | pass | 401 without a session (correct) | ✅ |
| 13 | Saved | `/saved` | `GET /api/wishlist`, `DELETE …` | pass | 401 without a session (correct) | ✅ |
| 14 | Settings (password, 2FA, devices, Google link) | `?settings=` | `/api/sessions`, `/api/account/*` | pass | 401 without a session (correct) | ✅ |
| 15 | Forgot password | `/forgot-password` | `POST /api/auth/password-reset` | pass | 204. "Check your email" shows. No error handling (P2) | ⚠️ |
| 16 | Reset password | `/reset-password?token=` | `POST /api/auth/password-reset/complete` | pass | A missing token gives "Check the form and try again." (P4) | ⚠️ |
| 17 | Sign out | profile menu | `POST /api/auth/sign-out` | pass | not tested (A1) | ⚠️ |
| 18 | Daily refresh, restock email | timers | — | not run | Runs each day without errors. 0 emails due | ✅ |

The live steps that took more than 2 seconds were three `POST /api/stores` calls in the Caddy log: 45.1 s, 2.4 s and 2.2 s. In my own tests, the slowest request was `GET /api/health` at 1.0 s (a cold start).

The live site gave no incorrect data. The live frontend bundle (`index-lLHsMl_o.js`) is the same as the local build of `1e91ae6`. So the live frontend agrees with the local code.

## 4. Problem table

| ID | Severity | Location | Problem | How to reproduce | Recommended fix |
|---|---|---|---|---|---|
| P1 | High | `frontend/src/api/http.ts:103-107`, `frontend/src/auth/AuthContext.tsx:31` | When the renewal token fails, `request()` only throws `unauthenticated`. `AuthContext` keeps the old account, so `DashboardLayout` never sends the user to `/login`. Each page shows "Couldn’t load this page · Sign in to continue." with a Retry button that cannot succeed. | Sign in on two devices. On device A, open Settings > Devices and sign out device B (or change the password). On device B, open any page or click Retry. | When a renewal fails, call a handler from `AuthProvider` that sets `account` to `null`. `DashboardLayout` then goes to `/login` and keeps `from`. |
| P2 | Medium | `frontend/src/pages/AuthPages.tsx:500` | `ForgotPasswordPage.submit` has no `try/catch` and no busy state. A 429 (more than 3 requests for one email in an hour), a 403 or a network error gives an unhandled rejection. The user sees no message. A double click sends two requests. | On `/forgot-password`, submit the same email 4 times in one hour. The 4th click does nothing visible. | Wrap the call in `try/catch`. Show `failureMessage(failure)` in a `role="alert"` element. Disable the button while the request runs. |
| P3 | Medium | `pipeline/catalogue_pipeline/check.py:69`, `backend/app/routes/stores.py` (`POST /api/stores`) | The quick check runs inside the request, with a 45-second limit. Live Caddy log: one `POST /api/stores` took 45.1 s and returned 502. Vercel’s proxy time limit may be shorter than 45 s (not verified, A5). The user waits with no progress message. | Add a slow or rate-limited store (log: `www.fugazee.com` → `retry_later (rate_limited)`, then `timeout`). | Lower the quick-check limit (for example 15–20 s), or run the check in the background and poll its status. Show "Still checking…" after a few seconds. |
| P4 | Low | `frontend/src/pages/AuthPages.tsx:445-452`, `:532`; `backend/app/schemas.py` (`token min_length=10`) | `/verify-email` and `/reset-password` do not check for a token. `/verify-email` says "Your email is confirmed" before any check. A missing token returns 422 "Check the form and try again.", which does not tell the user that the link is bad. | Open `https://the-catalogue-kappa.vercel.app/verify-email` (no token) and submit a password. Live API returns 422 "Check the form and try again." | If no token is present, show "This link is not complete. Request a new link." with a link to `/signup` or `/forgot-password`. Map a token validation error to `invalid_token`. |
| P5 | Low | `frontend/src/dashboard/pages/StorePage.tsx:122`, `backend/app/errors.py:35` | An incorrect store or product ID in the address (not a UUID) gives 422 `invalid_request`. The page shows "Couldn’t load products · Check the form and try again." and a Retry button, not "Not found". (Found by code reading.) | Signed in, open `/stores/abc`. | Return 404 `not_found` when a path parameter fails validation, or treat `invalid_request` on a GET as not found in the page. |
| P6 | Low | `backend/app/routes/auth.py` (`google_callback`), `frontend/src/pages/AuthPages.tsx:470` | Google sign-in with 2FA goes to `/two-factor` without the saved `return_to`. After the code, the user always goes to `/stores`, not to the page they asked for. | Sign out. Open a product link. Sign in with Google on an account with 2FA. | Pass `return_to` to `/two-factor` (query or challenge response). Use it in `TwoFactorPage`. |
| P7 | Low | `frontend/src/auth/AuthContext.tsx:31`, `frontend/src/api/http.ts:103-107` | Each page load of a signed-out visitor (including the landing page) sends `GET /api/me` → 401 → `POST /api/auth/refresh` → 401. Live network log shows this. 61 of the last 200 API log lines are 401. | Open `/` in a private window and look at the network log. | Skip the renewal when the browser has no session (for example, a non-HttpOnly `signed_in=1` flag cookie). Do not call `me()` on public pages. |
| P8 | Low | `.env.example:1`, `.env.example:16`, `README.md:13` | `.env.example` lists `WORKER_DATABASE_URL`, but no code reads it. Its header names `api/` and `worker/` folders that do not exist. The README names reference files that are not in the repository (`docs/` is git-ignored, and `check_shopify_store.py` is absent). | Read the files. | Remove `WORKER_DATABASE_URL` and the old folder names. Update the README reference list. |
| P9 | Low | Server `/home/ubuntu/the-catalogue-new` | The server is at `4f59235`. `origin/main` is at `1e91ae6`, 2 commits ahead. The difference is only `frontend/middleware.ts` (used by Vercel, not by the server). So the API runs the same code. The local branch `main` is old (`3e2175d`). | `git log -1` on the server and locally. | Run `deploy/deploy.sh` on the server at the next backend change. Update the local `main`. **Server change.** |
| P10 | Low | Server `/var/run/reboot-required` | The server needs a reboot (kernel or library update). | `ls /var/run/reboot-required` | Reboot in a quiet window. All units are `enabled`, so they start after a reboot. **Server change.** |
| P11 | Low | Server firewall | `ufw` is inactive. The server depends only on the AWS security group, which this audit could not see. SSH (22) listens on all addresses. | `sudo ufw status` | Confirm that the security group permits only 22 (from your IPs), 80 and 443. Optionally enable `ufw` with the same rules. **Server change.** |
| P12 | Low | `frontend/vercel.json` | Vercel page responses have no `Content-Security-Policy`, `X-Frame-Options` or `X-Content-Type-Options`. Another site can put the sign-in page in a frame (clickjacking). API responses have these headers from Caddy. | `curl -I https://the-catalogue-kappa.vercel.app/login` | Add a `headers` block in `vercel.json`: `X-Frame-Options: DENY` (or CSP `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`. |
| P13 | Low | Database `stores` table | Store `vedix.com` (458 products) is approved and ready, but no account monitors it. The refresh skips it, and nothing deletes it. | `SELECT … FROM stores` (Section 5). | Add a cleanup job for stores with no `account_stores` rows after N days. |
| P14 | Low | Server `/home/ubuntu/the-catalogue-new/.env.bak-20261107-193317` | An old copy of the secrets file stays on disk (mode 600, git-ignored). | `ls -la` in the project folder. | Delete it after you confirm that it is not needed. **Server change.** |
| P15 | Low | `frontend/` | `oxlint`: 0 errors, 14 warnings (`set-state-in-effect`, `only-export-components`). The build warns about a 508 kB chunk (`index-*.js`). | `npx oxlint`, `npm run build` | Split the landing page and the dashboard with `lazy()`. Clear the warnings when you change those files. |
| P16 | Low | Product gap | No route deletes an account or its data. | — | Add "Delete account" in Settings (needs a recent sign-in). |

## 5. Server health

| Item | Result |
|---|---|
| Uptime, load | 39 days, load 0.03 |
| Disk | `/` 28 GB, 33 % used (19 GB free) |
| Memory | 3.8 GB total, 2.6 GB available, swap not used. API: about 100 MB for each worker. |
| Services | `the-catalogue-api` active (since 2026-12-03 00:49, 0 restarts). `caddy` and `postgresql@18-main` active. PulseGrid units (`pulsegrid-api`, `-web`, `-worker`) share the host. |
| Start after reboot | `the-catalogue-api.service`, all 3 timers, `caddy` and `postgresql` are `enabled`. |
| Timers | refresh: last ran 2026-12-05 06:01, OK. send-alerts: hourly, "0 sent, 0 failed". backup: daily 03:00, 4 dumps present, folder mode 700. |
| Cron | No crontab for `ubuntu` or `root`. Only the system `e2scrub_all`. |
| Ports (listen) | Public: 22 (sshd), 80 and 443 (Caddy). Local only: 8000 (catalogue API), 8100 and 3000 (PulseGrid), 5432 (PostgreSQL), 6379 (Redis), 2019 (Caddy admin), 53 (resolver). |
| Proxy | Caddy (no nginx). `/etc/caddy/Caddyfile` agrees with `deploy/Caddyfile.the-catalogue`. |
| API log (last 200 lines) | No tracebacks in 30 days. Repeated: 5 × `POST /api/stores 502` (`check_failed`), 61 × 401 (signed-out page loads, P7), 21 × 404, 7 × 403. The log shows visitor IPs (port `:0`), so the `PROXY_SECRET` path works. |
| Caddy access log (last 2000 lines) | 1478 × 301 (page redirects to Vercel), 235 × 308 (HTTP → HTTPS), 137 × 401, 5 × 502. Slow: `/api/stores` 45.1 s, 2.4 s, 2.2 s. No errors in the Caddy service log. |
| SSL | `thecatalogue.duckdns.org`: Let’s Encrypt, expires 2027-02-05. `the-catalogue.duckdns.org`: expires 2027-01-24. Caddy renews them. Vercel serves its own certificate. |
| Code differences | Server `4f59235` vs local and `origin/main` `1e91ae6`: only `frontend/middleware.ts` (P9). `git status` on the server: clean. Ignored files: `.env`, `.env.bak-20261107-193317`. |
| Environment variables (server `.env`, mode 600) | APP_BASE_URL present · APP_ENV present (`production`) · COOKIE_SECURE present (`true`) · DATABASE_URL present (role `catalogue_api`) · MIGRATION_DATABASE_URL present (role `catalogue_owner`) · JWT_SIGNING_KEY present · TOTP_ENCRYPTION_KEY present · GOOGLE_CLIENT_ID present · GOOGLE_CLIENT_SECRET present · GOOGLE_REDIRECT_URI present · SMTP_HOST present · SMTP_PORT present · SMTP_USERNAME present · SMTP_PASSWORD present · EMAIL_FROM present · EMAIL_REPLY_TO missing (optional) · PROXY_SECRET present. No `CHANGE_ME` placeholders. |
| Database | Reachable. Alembic version `0008` (latest). 1 account, 1 active session, 2 stores, 1 monitored store, 473 products, 534 variants, 10 updates, 1 active alert, 1 saved product, 30 store checks (10 failed). No orphan alerts or saved products. The API role has only SELECT, INSERT, UPDATE and DELETE, and no role is a superuser. |
| External services | From the server: `smtp.gmail.com:587` answers (220). Google OpenID configuration: 200. A monitored Shopify store: 200 in 0.35 s. |
| Reboot | `/var/run/reboot-required` present (P10). OS: Ubuntu 26.04.1 LTS. No pending security updates are listed. |

## 6. Security

| Item | Result |
|---|---|
| Debug mode on in production | **Not found.** `APP_ENV=production`. `/api/docs` and `/api/openapi.json` return 404. |
| CORS set to `*` | **Not found.** The API sends no CORS headers. A preflight from another origin gets 405. Writes need the app origin and a CSRF token (live test: 403 `csrf_failed`). |
| Secrets in the Git history | **Not found.** 11 commits were searched. `.env`, `*.pem` and `client_secret_*.json` were never committed. `.env.example` has only `CHANGE_ME` placeholders. Note: a Google OAuth client file is in the local `docs/` folder. It is git-ignored, so keep it out of Git. |
| Open database ports | **Not found.** PostgreSQL listens on `localhost` only. `pg_hba` permits only local and `127.0.0.1`/`::1` connections with `scram-sha-256` or `peer`. Redis listens on localhost only. |
| Default passwords | **Not found.** The server `.env` has no `CHANGE_ME` values. SSH password login is off (`passwordauthentication no`, `permitrootlogin prohibit-password`). |
| Unnecessary open ports | **Not found on the host.** Only 22, 80 and 443 are public. Caddy admin (2019) is local only. Note: `ufw` is off, so the AWS security group is the only firewall (P11). |
| Other | No `X-Frame-Options` or CSP on Vercel pages (P12). An old `.env` backup is on the server (P14). Cookies are `HttpOnly`, `Secure` and `SameSite=Lax`, and API responses send `Cache-Control: no-store`. A forged access token returned 401. |

## 7. Fix plan (in sequence of priority)

1. **P1** — Send the user to `/login` when the session ends during use (`http.ts`, `AuthContext.tsx`).
2. **P2** — Add error handling and a busy state to the "Forgot password" form.
3. **P3** — Shorten the add-store check, or move it to the background with polling. Show progress text.
4. **P12** — Add security headers in `vercel.json`.
5. **P4, P5** — Show clear messages for a missing link token and for an incorrect ID in the address.
6. **P11** — Confirm the AWS security group rules. Optionally enable `ufw`. **Server change.**
7. **P10** — Reboot the server in a quiet window. **Server change.**
8. **P9** — Deploy `origin/main` with `deploy/deploy.sh` at the next backend change. **Server change.**
9. **P14** — Delete `.env.bak-20261107-193317` after confirmation. **Server change.**
10. **P6, P7** — Keep `return_to` through Google + 2FA. Stop the extra `/api/me` and `/refresh` calls for signed-out visitors.
11. **P13** — Add a cleanup job for stores that no account monitors. (A code change. The job then deletes data on the server.)
12. **P8, P15, P16** — Update the docs, clear the lint warnings, split the bundle, and plan "Delete account".

## 8. Assumptions

- **A1:** I did not test the signed-in flow on the live site. A new account needs an email link to a real inbox, and the only account on the server is a real user. I do not enter passwords on a production site. Local e2e tests (fake API, real HTTP client) covered the signed-in flow: 48 passed, 4 skipped.
- **A2:** I did not run the backend tests (`backend/tests`). Local PostgreSQL was not running, and the test fixture runs Alembic `downgrade base` and `upgrade head`. Rule 6 forbids migrations. Pipeline tests: 39 passed. Frontend unit tests: 74 passed. Type check: 0 errors. `ruff` (backend and pipeline): 0 errors.
- **A3:** For the same reason, I could not start the real API locally. The local flow was run through Playwright with `e2e/fakeApi.ts`.
- **A4:** The task names nginx. The server uses Caddy, so I read `/etc/caddy/Caddyfile` and the Caddy logs instead. `/etc/nginx` does not exist.
- **A5:** I did not verify Vercel’s proxy time limit. P3 says the 45-second request *may* be longer than that limit.
- **A6:** I built the frontend into a temporary folder (`$TMPDIR`) and ran tools without caches, so the audit changed no project file except this report.
- **A7:** I ran the sandboxed commands for SSH and the local e2e server outside the local sandbox, because the sandbox blocked the network connection and the local port. All server commands were read-only. Database queries ran in `BEGIN READ ONLY … ROLLBACK`.
- **A8:** I did not send `POST /api/auth/signup` or `GET /api/auth/google/start` on the live site. The first sends an email, and the second writes an OAuth state row.
- **A9:** P5 and P6 come from code reading. I did not see them on the live site.

## 9. Test data

| Item | Where | Created by | Notes |
|---|---|---|---|
| `rate_limits` row, key `email:to:claude_test_audit@example.com` (count 1) | Production database | Live "Forgot password" test (step 15) | No account uses this address, so the server sent no email and created no `auth_tokens` row. The row has no effect after 1 hour. |
| `rate_limits` row, key `email:ip:<auditor IP>` (count 1) | Production database | The same request | A side effect of the same test. The key holds the auditor's IP, not the `claude_test_` prefix. It has no effect after 1 hour. |

No other data was created. No account, store, alert or saved product was created.
