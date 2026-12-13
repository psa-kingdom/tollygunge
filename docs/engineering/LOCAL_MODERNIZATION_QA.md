# Isolated local modernization environment

The local modernization review uses PostgreSQL 17.12 from the [official Windows binaries archive](https://www.enterprisedb.com/download-postgresql-binaries), extracted under `../.tools/postgresql-17.12/pgsql`. Its source ZIP is `../.tools/postgresql-17.12-4-windows-x64-binaries.zip` and its verified SHA-256 is `a8cc32b7b87f849fe02f53a07a08f5f3fea1941bd607d347f1454e0502806a08`. The vendor's [checksum file](https://get.enterprisedb.com/postgresql/postgresql-17.12-4-windows-x64-binaries.zip.sha256) provides that value. Only `bin`, `lib`, and `share` are needed to run the server; pgAdmin is not used.

The cluster data lives at `../.tools/pgdata-tpa`, listens only on `127.0.0.1:55439`, and contains the disposable `tpa_modernization` database. A Git-ignored `.env.local` points solely to that database and disables real email operations. Random synthetic staff credentials are in Git-ignored `.local/modernization-qa-account.txt`. Neither file belongs in Git or staging. Do not replace these values with hosted credentials.

## Start or stop

From `tollygunge`, in PowerShell:

```powershell
& '..\.tools\postgresql-17.12\pgsql\bin\pg_ctl.exe' -D '..\.tools\pgdata-tpa' -l '..\.tools\pgdata-tpa\server.log' -o '-h 127.0.0.1 -p 55439' start
& '..\.tools\postgresql-17.12\pgsql\bin\pg_ctl.exe' -D '..\.tools\pgdata-tpa' stop
```

Before migration, verify `SELECT current_database(), inet_server_addr()` returns `tpa_modernization` and `127.0.0.1`. `scripts/migrate.mjs` also checks the exact `TPA_DATABASE_NAME`. To refresh the synthetic administrator after changing its random password, run `scripts/seed-modernization-local.mts` with `TPA_LOCAL_QA_PASSWORD` set; it refuses non-loopback databases and every name except `tpa_modernization`.

For a standalone Next build on Windows, use `next build --webpack`, then copy `.next/static` and `public` into `.next/standalone` before running `server.js`. If the old output is locked by a running preview, set `TPA_NEXT_DIST_DIR=.next-modernization` for the build and its server or acceptance process, and use that directory in place of `.next`. The alternate output is Git ignored. Supply `.env.local` variables to the standalone process explicitly; the server changes its working directory and does not load the repository root's `.env.local` itself. The local browser URL is `http://127.0.0.1:3004/admin`.

## Current evidence and limits

- Migrations 001–071 applied to `tpa_modernization`; 071 adds empty accounting foundation tables and leaves current finance records unchanged. A repeat invocation is idempotent.
- `npm run test:db` passed 5/5 with only this loopback database.
- A synthetic administrator signed into the real `/admin` route; real Members, Events, Publishing, Communications and Finance routes rendered. The event creation dialog opened and closed without submitting a record.
- The refreshed standalone preview at `http://127.0.0.1:3004/admin` uses the isolated database. The focused browser route sweep passed across 320, 390, 768, 1024 and 1440 pixel widths in light and dark modes; member profile, participant permissions and staff workspace navigation also passed their focused checks.
- The complete isolated portal browser suite passed with 74 tests, 28 expected viewport skips and zero failures after obsolete `.next` output was removed. The real Members page and expanding left navigation were checked in the browser. Keep several gigabytes of free disk space for Playwright traces and Next build output; a prior low-space run produced `ENOSPC` while copying a trace.
- The local database starts empty except for that synthetic staff identity. Dense real-data tables, member states, finance approvals, outbound email and provider integrations require additional isolated fixtures and acceptance. No production data or provider credentials were used.
- The executive dashboard currently has repeatable synthetic fixtures in this same isolated database: 126 members, four upcoming events with 218 registrations, approved finance entries and pending review items. `scripts/clear-executive-preview.mts` removes only those identified fixtures, and `scripts/seed-executive-preview.mts` restores them. The accounting foundation test uses a transaction that rolls back its own sample journals; it does not change this preview data.
