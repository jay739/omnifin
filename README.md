![Omnifin](images/banner.svg)

[![Docker Hub](https://img.shields.io/docker/pulls/jayakrishnakonda/omnifin?label=docker%20pulls)](https://hub.docker.com/r/jayakrishnakonda/omnifin)
[![GitHub release](https://img.shields.io/github/v/release/jay739/omnifin)](https://github.com/jay739/omnifin/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Based on jfa-go](https://img.shields.io/badge/based%20on-hrfee%2Fjfa--go-6366f1)](https://github.com/hrfee/jfa-go)

> **Hard fork of [hrfee/jfa-go](https://github.com/hrfee/jfa-go) by Harvey Tindall.**
> The original design, architecture, and the vast majority of the codebase belong to Harvey Tindall and the jfa-go contributors. Omnifin exists to extend it with tighter Jellyfin integration, a redesigned UI/email system, and homelab-focused features. All original copyright is preserved; see [Credits](#credits--acknowledgements).

---

**Omnifin** is a unified Jellyfin user-management toolkit: invites, account lifecycle, password resets, multi-channel notifications, and deep Jellyfin integration, packaged into a single self-hosted binary.

##### Quick links: [Desktop client](#desktop-client-tauri) · [Docker](#docker) · [Build from source](#build-from-source) · [Migrate from jfa-go](#migration-from-jfa-go) · [Credits](#credits--acknowledgements)

---

## What's new in Omnifin vs jfa-go

These features are exclusive to this fork and are not (yet) in upstream jfa-go.

### Jellyfin-powered announcement variables

Announcement emails and markdown templates can embed live Jellyfin library data using `{{double-brace}}` placeholders. On send, Omnifin queries Jellyfin and substitutes real values:

| Variable | Output |
|---|---|
| `{{recent_movies_grid}}` | 3-column poster grid of the 6 most recently added movies, each linked to the Jellyfin detail page |
| `{{recent_shows_grid}}` | Same for TV series |
| `{{featured_movie}}` | Full card, large poster, title, year, rating, genres, overview excerpt, "Watch Now" button |
| `{{featured_show}}` | Same for the most recently added show |
| `{{recent_movies}}` | Plain markdown bullet list (title + year + rating) |
| `{{recent_shows}}` | Same for shows |
| `{{recent_episodes}}` | Same for individual episodes |
| `{{top_genres}}` | Top 5 genres from recent movie additions |
| `{{longest_movie}}` | Title and runtime of the longest newly added movie |
| `{{user_count}}` | Total user count |
| `{{active_users_30d}}` | Users active in the last 30 days |
| `{{date}}` / `{{weekday}}` / `{{month_year}}` | Formatted date strings |
| `{{server_name}}` / `{{server_url}}` | Jellyfin server name and URL |

Plus Jellystat-backed analytics (pulled from a sidecar `jellyfin-stats-api` service if you run one):

| Variable | Output |
|---|---|
| `{{community_stats}}` | Pre-formatted "X plays · Y h watched · Z active watchers" line |
| `{{top_titles_30d}}` | Markdown list of the most-watched titles in the last 30 days |
| `{{top_users_30d}}` | Markdown list of the top watchers |
| `{{top_clients_30d}}` | Most-used Jellyfin client apps |
| `{{watch_plays_30d}}` / `{{watch_time_30d}}` / `{{active_watchers_30d}}` | Headline numbers |

The **announcement preview** in the admin panel substitutes shared variables, including poster images. Recipient fields are resolved separately for each selected user during delivery.

Use single braces for recipient fields in either the subject or message body:

| Field | Output |
|---|---|
| `{username}` | The recipient's Jellyfin username |
| `{last_login}` | The recipient's Jellyfin last-login date and time, including seconds, timezone, and UTC offset |

For example, `Your last login was {last_login}.` works in immediate, test, and scheduled announcements. Dates use the Omnifin server's local timezone, controlled by its timezone configuration. Accounts without a recorded login display `No login recorded`.

Last login records authentication time, which differs from last playback or activity. This field supplies a timestamp and does not automatically select or suspend accounts after six months.

### Administrator access during a Jellyfin outage

For administrator sign-in that works independently of Jellyfin, use Omnifin's local administrator account. In Settings, disable **Use Jellyfin for authentication** and configure the **Web Username**, **Web Password**, and **Admin email address**. These correspond to `ui.jellyfin_login = false`, `ui.username`, `ui.password`, and `ui.email` in `config.ini`; restart Omnifin after changing them. Ordinary-user sign-in still uses Jellyfin.

Local administrators can create, list, and email invitations while Jellyfin is unavailable. Invitation redemption creates an account in Jellyfin and requires Jellyfin to be reachable.

Omnifin saves the user directory in its own database after successful user-list synchronization and personalized announcement lookups. During a Jellyfin outage, account listings and personalized immediate or scheduled announcements use that saved directory, including after an Omnifin restart. Names, last-login timestamps, activity, and Jellyfin account status are last-known values. Current email addresses and notification preferences are read from Omnifin's contact records when the message is sent.

Before the first successful directory synchronization, existing saved email contacts remain available. Their addresses appear in place of unknown usernames, and `{last_login}` reports that Jellyfin has not been synced. The directory is replaced after successful synchronization, so a confirmed empty Jellyfin user list does not resurrect old contacts. Preserve Omnifin's database volume across container replacements.

The announcement **Send test** action sends to the configured **Admin email address** for local administrators. Email delivery uses the configured email provider independently of Jellyfin. Playback, Jellyfin password changes, account provisioning, and changes to Jellyfin account status require a reachable Jellyfin server. Local administrator sign-in does not authenticate ordinary Jellyfin users from saved directory data.

### Smart user selection

"Smart select" dropdown on the accounts toolbar lets you select users by criterion with one click:

- Inactive 7 / 30 / 90 days
- Expiring in 7 / 30 days
- Never logged in
- Clear selection

The selection then plugs into any existing bulk action, most useful for sending a targeted "we miss you" announcement to everyone inactive 30+ days, or extending expiries on everyone who's active.

### Messages workspace

Open **Messages** to manage named drafts and templates saved on this Omnifin server. Categories and search organize the library. Each save records a new version and retains up to 20 previous versions; loading a previous version changes the editor until you explicitly save it. Concurrent edits are checked so a stale save cannot overwrite a newer version.

Select a preview recipient to render their username and recorded last-login timestamp using the same renderer as delivery. Preview does not send a message. Existing templates and file templates can be loaded as copies. Select recipients and choose **Review and send** to open the existing immediate or scheduled composer. Unsaved edits are retained after failed requests and you are warned before leaving the editor.

### Saved audiences

The Messages workspace includes reusable audiences based on last login, last activity, never logged in, or upcoming expiry. Inactivity can use days or calendar months. Six calendar months is calculated with month-end clamping, rather than substituting 180 days. Accounts without the selected date are excluded from inactivity audiences; **Never logged in** is a separate condition.

Preview shows the cutoff, directory source and observation time, browser timezone, last login, last activity and expiry for every match. An existing saved directory remains available during a Jellyfin outage. Matching dates are last-known values and may reflect Jellyfin's cache. Changing criteria invalidates the previous selection until preview is refreshed. Audience definitions do not suspend or modify accounts.

### Account details

Open an account to view recorded login and activity dates, expiry, notification routes, invitation origin, recent changes, and message outcomes. This summary reads the saved directory and local history, so it remains available during a Jellyfin outage. Live Jellyfin controls and activity remain in a separate expandable section.

### Connections

The Connections page reports Omnifin, Jellyfin and email separately. Jellyfin failure does not hide local administrator tools. Email starts as configured until explicitly checked. **Check email connection** connects and authenticates to supported SMTP providers without sending a message; it does not prove inbox delivery. Other providers require an explicit test message.

### Local administrator settings

Settings includes the single local administrator account. A blank replacement password keeps the configured password. Saving requires an Omnifin restart before the credentials change, and the panel shows the currently active account and pending restart state. Local sign-in cannot be disabled when it is the only configured login method.

### Personal account-table views

Save column visibility, comfortable or compact spacing, search, and sorting as a named view in Accounts. Views are stored on the server for the signed-in administrator, with the selected view remembered in this browser. Username remains visible. Last-login timestamps include the browser timezone and can be sorted independently of last activity.

### Scheduled announcements

The announce modal has a **"Send at"** datetime picker. Leave blank to send now (original behaviour); fill with a future time to queue the announcement. A background daemon polls every 60s, dispatches due items via the same multi-channel pipeline (email/Telegram/Discord/Matrix), and marks them sent. Queue persists across restarts.

Open **Delivery center** in the sidebar, or **Delivery history** in Accounts or Messages, to review immediate sends, scheduled messages, test sends, and recorded account operations. Times include the browser timezone. Per-recipient channel outcomes distinguish provider acceptance from actual inbox delivery. Pending jobs can be canceled after confirmation; the delivery center retains the canceled record. Delivered messages cannot be recalled, and a delivery in progress cannot be canceled until its attempt finishes.

Scheduled jobs record delivery outcomes per recipient and channel. Acknowledged sends are skipped on retry; remaining failures retry after 1, 2, 4, and 8 minutes, stopping after five attempts. The queue API exposes attempts, the next retry time, errors, and channel outcomes. If an interrupted attempt has no recorded outcome, the job stops for review rather than automatically replaying it. Verify the delivery outcome before creating a replacement job. Immediate sends stop after a failed attempt and require explicit review and retry. Manual retry skips successful channels and refuses to replay unconfirmed outcomes. The composer supplies a request identifier for immediate and scheduled submissions, so repeating the same request returns its existing receipt instead of sending or scheduling a second copy. Account-operation failures are recorded as unconfirmed because some changes may already have completed; inspect the accounts before repeating them.

### Activity-based expiry auto-extension

Opt-in via `[user_expiry] auto_extend_on_activity = true`. When a user with a stored expiry has logged into Jellyfin recently and their expiry is approaching, the user daemon automatically pushes it out. Tunable: `auto_extend_if_active_within_days` (default 7), `auto_extend_window_days` (default 14), `auto_extend_by_days` (default 30). Fires the `expiry_extended` webhook.

### Generic webhook system

`config.ini` under `[webhooks]` accepts pipe-separated URI lists per event:

| Event | Fires when |
|---|---|
| `created` (legacy) | A user is created via invite |
| `invite_used` | Same trigger, modern envelope |
| `user_expired` | Daemon disabled or deleted an expired user |
| `expiry_extended` | Auto-extension or admin push extended a user |
| `announcement_sent` | An announcement was successfully dispatched |

Payload format: `{event, payload, sent_at}`. Fan-out is goroutine-bounded (16-slot semaphore) so a misconfigured fan-out can't exhaust sockets. Plug straight into n8n / Home Assistant / Discord webhooks / Slack / etc.

### Send-test-to-admin

Every announce modal has a **"Send test to me"** button that delivers the exact email (with all `{{vars}}` substituted) only to the logged-in admin's own account, via every configured channel. Used to catch typos and broken layout before pushing to N users.

### Dashboard Jellystat widget

A "Watch stats (last 30 days)" card on the admin dashboard, showing total plays, watch time, active watchers, member count, top watchers, and top titles. Pulls from the same Jellystat endpoint the announcement variables use, so what you see on the dashboard matches what users see in emails. Refreshes every 5 minutes; hides itself if Jellystat is unreachable.

### Redesigned email templates

All transactional emails (welcome, invite, password reset, expiry reminder, account expired, deletion, and more) have been rebuilt in MJML with:

- Per-email-type accent colour strips (green = welcome, amber = warning, red = critical, indigo = account update, blue = invite/confirmation)
- Eyebrow labels, info cards with left-border highlights, and dark-mode metadata
- "Open Jellyfin" CTA button in the welcome email
- Email-client-safe HTML with tested inline-style rendering

### Security hardening

- **Rate limiting** on all public-facing endpoints: login (10 req/min), invite signup (5 req/min), password reset (5 req/min)
- **Security response headers** on every response: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security` (when behind TLS proxy)
- **Swagger UI** moved behind authentication
- **XSS fix** in the invite form, username HTML-escaped before DOM insertion
- **Auth header panic fix**: malformed `Authorization` headers no longer crash the server
- **Backup upload cap**: 100 MB limit on restore file uploads

### UI / UX

- Dark design system with consistent color tokens
- Dashboard activity widget
- Announcement draft auto-saved to `localStorage`
- Drag-and-drop `.md` file loading into the announcement editor
- Variable chips in the announcement editor, click to insert `{{varname}}` at cursor
- Sidebar locked before login, cannot interact with navigation before authentication completes

---

## Core features (inherited from jfa-go)

- **Invites**: single- or multi-use signup links with per-invite expiry, library profiles, captcha, and email-the-invite
- **Account lifecycle**: per-user expiry with auto-disable / auto-delete; expiry reminder emails
- **Password resets**: email-based flow bridging Jellyfin's PIN system; self-service reset on the My Account page
- **My Account page**: users update password, email, notification contacts; optional referral invite links
- **Multi-channel messaging**: SMTP / Mailgun, Telegram, Discord, Matrix; per-event templates
- **Bulk admin tools**: enable/disable, delete, apply profiles, send Markdown announcements
- **Integrations**: Jellyseerr & Ombi provisioning, Discord role assignment, Telegram/Matrix contact linking
- **Backups**: scheduled BadgerDB snapshots with configurable retention, with validated restores that retain the previous database
- **Activity log**: auditable record of all admin and lifecycle events

---

## Incomplete account setup

Account creation and profile setup are reported separately. If Jellyfin creates an account but a policy, configuration, display preference, integration, or contact synchronization step fails, Omnifin returns the existing user ID, `setup_complete: false`, and named `failed_stages` with HTTP 502. Invitations are consumed once the account exists, and signup pages show an incomplete-setup notice instead of a success redirect.

The administrator creation dialog stays open and offers **Retry setup** for that existing user ID. Retry reapplies the selected profile and contact settings; it does not create a Jellyfin account, consume an invitation again, replay creation events, or send another welcome email. Integration setup can use the password already entered in the dialog, which is never stored for retries.

After closing the dialog, find the existing account in Accounts and use **Apply settings** to reapply the selected profile. Integrations that have not imported the account need their own import or synchronization flow before applying their template. The admin API also supports `POST /users/{id}/setup` with the original account details and selected profile; it always reads that existing Jellyfin account first. A failed setup is not permission to submit the signup form again.
## Web session renewal

The web client renews an expired access token once through the appropriate administrator or My Account refresh endpoint. Concurrent requests share one renewal. The page and unsaved form fields stay in place, and successful background renewal does not start another set of polling timers.

Requests are retried only after a 401 bearing the server middleware's `AUTHENTICATION_REQUIRED` marker, which is emitted before an API handler runs. Connection failures, timeouts, and ordinary application errors do not replay writes. If renewal is rejected, the login form opens once and protected polling stops until sign-in succeeds. Temporary renewal failures keep the saved refresh credential; **Retry saved session** can recover without entering credentials again.
## Identifying a running build

`GET /health` and `omnifin -version` report the release version, full source revision, build mode, build time, and updater mode. The CLI command exits without reading the application configuration or starting services. Development builds without source metadata identify themselves as development/unknown.

Container builds receive version, revision, and timestamp arguments explicitly because the Docker context excludes `.git`. OCI image labels carry matching values. The release workflow runs the image's version command and checks those labels before publishing, then attaches the source-to-image digest mapping to the GitHub release. For a local image build, pass `VERSION`, `REVISION`, `BUILD_TIME` (Unix seconds), and `BUILD_DATE` (UTC RFC3339) as Docker build arguments.

## Restoring a database backup

In Settings, open Backups to select a server backup or upload a `.bak` file. Uploads must fit within the 100 MB request limit. Omnifin checks that the archive can be decoded before accepting a restore, and the page shows Restarting only after that acceptance. A rejected restore leaves the backup dialog open with an error so you can choose another file.

On restart, Omnifin loads the archive into a separate database before replacing the current one. Keep enough free space for the upload, replacement database, and existing database. The previous database is retained beside `db` in a directory named `db-<timestamp>-pre-<backup filename>`. If preparation fails, startup continues with the original database and logs the restore error. If a final move and its rollback both fail, startup stops and logs the original database location for recovery.

The restore does not combine databases. Changes made after the selected backup are replaced by that backup's contents. It restores Omnifin's database, not Jellyfin's database or Omnifin's configuration files.

For development, run the browser regression checks with `node scripts/backup-restore.test.cjs` after installing npm dependencies. CI runs these checks alongside the Go suite.

---

## Install

### Desktop client (Tauri)

A separate native desktop client is shipped alongside the server. It's **not** another server, it's a thin native window (built with Tauri 2.x + Rust) that points at an Omnifin server you've already deployed. Think of it like Discord Desktop or Notion Desktop: a native shell around the web UI.

On first launch it asks for your server URL (e.g. `https://omnifin.example.com` or `http://192.168.1.10:8056`), saves it locally, and from then on it opens straight to that server.

#### Screenshots

| Connect | Login | Dashboard |
|:---:|:---:|:---:|
| ![Desktop client, connect to server](images/01-omnifin-desktop-client-connect.png) | ![Desktop client, login](images/03-omnifin-desktop-client-login.png) | ![Desktop client, dashboard](images/02-omnifin-desktop-client-dashboard.png) |
| Point the client at your Omnifin server | Sign in with your admin credentials | Manage users, invites, and announcements |

**Native features:**
- System tray icon (left-click → show, right-click → quick menu)
- Native menu bar: Change Server URL (⌘,), Reload (⌘R), Find in Page (⌘F), Open in Default Browser (⌘⇧O), Zoom (⌘+/-/0), Quit (⌘Q)
- Recent Servers submenu (auto-populated, last 5)
- New Window (⌘N), open a second window pointed at a different Omnifin server
- Window size + position persisted across launches
- Single-instance enforced, second launch focuses the existing window
- Window title shows the current server host
- Standard Edit menu (Undo / Redo / Cut / Copy / Paste / Select All)

**Downloads on every [GitHub Release](https://github.com/jay739/omnifin/releases):**

- **macOS:** `Omnifin_<ver>_aarch64.dmg` (Apple Silicon, runs on Intel via Rosetta 2)
- **Windows:** `Omnifin_<ver>_x64-setup.exe` (NSIS installer)
- **Linux:** `Omnifin_<ver>_amd64.deb` / `.AppImage` / `_x86_64.rpm`

> macOS users: until the app is code-signed, the first launch needs:
> ```sh
> xattr -dr com.apple.quarantine /Applications/Omnifin.app
> ```
> to clear the Gatekeeper quarantine flag set by the browser when downloading the DMG.

Source lives in [`desktop/`](desktop/).

### Docker

```sh
docker run -d \
  --name omnifin \
  -p 8056:8056 \
  -e PUID=1000 \
  -e PGID=1000 \
  -e TZ=Etc/UTC \
  -v /path/to/omnifin/data:/data \
  -v /path/to/omnifin/config:/omnifin/config \
  -v /etc/localtime:/etc/localtime:ro \
  --restart unless-stopped \
  jayakrishnakonda/omnifin:latest
```

Then open `http://localhost:8056` for the first-run setup wizard.

#### Docker Compose

```yaml
services:
  omnifin:
    image: jayakrishnakonda/omnifin:latest
    container_name: omnifin
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    ports:
      - "8056:8056"
    volumes:
      - ./data:/data
      - ./config:/omnifin/config
      - /etc/localtime:/etc/localtime:ro
    healthcheck:
      test: ["CMD-SHELL", "curl -f http://localhost:8056 || exit 1"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s
```

#### Volumes

| Container path | Purpose |
|---|---|
| `/data` | Database, generated config, backups. Must be persistent. |
| `/omnifin/config` | Optional: custom HTML/email templates, announcement template directory. |
| `/etc/localtime` (ro) | Keeps container timezone aligned with host. |

### Build from source

#### Prerequisites

- Go 1.24+
- Node.js 20+, npm
- `swag`: `go install github.com/swaggo/swag/cmd/swag@v1.16.4`
- `make`

#### Steps

```sh
git clone https://github.com/jay739/omnifin.git
cd omnifin
make all
# Binary: build/omnifin   Assets: build/data/
```

#### Build a local Docker image

```sh
make all
docker build -f Dockerfile.local -t omnifin:local .
```

---

## Migration from jfa-go

> The old `jayakrishnakonda/jfa-go:custom` image is **deprecated** and will receive no further updates. Migrate to `jayakrishnakonda/omnifin`.

**Change your image reference:**

```yaml
# Before
image: hrfee/jfa-go:latest
# or
image: jayakrishnakonda/jfa-go:custom

# After
image: jayakrishnakonda/omnifin:latest
```

**Everything else carries over unchanged:**

- Existing `/data` directory, same BadgerDB schema
- Existing `config.ini`, `jfa-go:` template prefix and `/jfa-go/config/...` paths are still resolved
- Existing backups (`jfa-go-db-*.bak`), restorable via `-restore`
- All user accounts, invites, profiles, custom emails, announcement templates

The legacy `/jfa-go/config` bind-mount target is still recognised, so existing Compose files keep working without changes.

---

## Environment variables

| Variable | Purpose |
|---|---|
| `OMNIFIN_CONFIG_HOST` | Map container-style `/omnifin/config/...` paths to a host directory when running the binary directly. |
| `JFA_GO_CONFIG_HOST` | Legacy alias for `OMNIFIN_CONFIG_HOST`. |
| `PUID` / `PGID` | UID/GID the process runs as (Docker). |
| `TZ` | Timezone, e.g. `America/New_York` (Docker). |

---

## Usage

```
omnifin [command] [flags]

Commands:
  start       Start as a daemon
  stop        Stop a daemonised instance
  systemd     Write an omnifin.service unit file to the current directory

Flags (excerpt):
  -config, -c   Path to config file
  -data, -d     Path to data directory
  -debug        Enable debug logging and pprof
  -host         Listen address override
  -port, -p     Listen port override
  -restore      Path to a .bak file to restore from
  -swagger      Expose Swagger UI (requires authentication)
  -help, -h     Print help
```

---

## Roadmap

Open items I'd like to tackle in v1.4.0+:

- Friendly error page when the configured server is unreachable (currently the webview shows the browser's default "can't connect")
- Splash window on app launch + loading screen between Connect and remote render
- Auto-refresh the desktop client when the system wakes from sleep
- Native OS notification when long-running admin actions complete in the background
- Authentik / OIDC login for the admin panel
- Per-user watch-time column on the accounts page (the dashboard widget covers community totals; per-user is still TODO)
- Jellyseerr request-approval webhook bridge
- macOS code signing + notarization so the `xattr` step isn't needed

---

## Contributing

Pull requests are welcome. For substantial changes, open an issue first.

For bugs or features that are not specific to Omnifin's divergence from upstream, consider opening them at [hrfee/jfa-go](https://github.com/hrfee/jfa-go) where they benefit a wider audience.

---

## Credits & Acknowledgements

### Original author, Harvey Tindall (hrfee)

**[jfa-go](https://github.com/hrfee/jfa-go)** was created and is maintained by **[Harvey Tindall](https://github.com/hrfee)**. The core architecture, user management engine, multi-channel notification system, invite system, MJML pipeline, and the vast majority of the Go and TypeScript code in this repository are Harvey's work.

Omnifin is a personal fork. If you want a mature, well-supported tool with a wider community, **use upstream jfa-go**. The original MIT license and copyright notice are preserved verbatim in [LICENSE](LICENSE).

All jfa-go contributors: [hrfee/jfa-go/graphs/contributors](https://github.com/hrfee/jfa-go/graphs/contributors)

### Omnifin maintainer

Jayakrishna Konda, [github.com/jay739](https://github.com/jay739)

### Stack this builds on

- **[Jellyfin](https://github.com/jellyfin/jellyfin)**: open-source media server
- **[gin-gonic/gin](https://github.com/gin-gonic/gin)**: HTTP framework
- **[MJML](https://mjml.io/)**: responsive email framework
- **[BadgerDB](https://github.com/dgraph-io/badger)**: embedded key-value store
- Jellyseerr, Ombi, Authentik, Tailscale, and the broader self-hosting community

---

## License

MIT.

Both the original jfa-go license (Copyright 2025 Harvey Tindall) and the Omnifin additions (Copyright 2026 Jayakrishna Konda) are preserved in [LICENSE](LICENSE).

### Container liveness

Images include an executable health probe, so distroless images need no shell or curl. `omnifin -healthcheck` checks `http://127.0.0.1:8056/health`, exits zero only for HTTP 200 with `status: ok`, and times out after three seconds. Set `OMNIFIN_HEALTH_URL` when using a custom port or URL prefix. It runs before configuration loading and never opens the application database.

This measures the HTTP listener, not Jellyfin or email readiness. An optional integration outage must not make the process unhealthy. Docker probes every 30 seconds after a 120-second start period and marks three consecutive failures unhealthy. Docker restart policies alone do not recover an unhealthy running process. Configure a host monitor or orchestrator with bounded retries and operator-visible logs.
### Container updates

Docker builds do not poll the inherited binary updater or replace their running executable. The About dialog explains that updates belong to the container deployment and links to Omnifin releases. The update API reports `container_managed` and rejects attempts to apply a binary update, including stale update information. This applies even when the in-app update preference is enabled. Promote a published image through the deployment process and recreate the Omnifin container.

### Local administrator access alongside Jellyfin sign-in

Keep `[ui] jellyfin_login = true` for existing Jellyfin accounts. Set `[ui] local_admin_fallback = true` to also enable the local Omnifin administrator credentials configured in `[ui] username` and `password`. The fallback is disabled by default and requires both local credential fields. Local administrator login, token renewal, invitations, and messaging remain available while Jellyfin is unreachable. Ordinary user sign-in continues through Jellyfin.

The login form identifies the expected account type and displays failures directly beside the credentials. Error notifications remain above the sign-in overlay, including when a saved session expires while another dialog is open.
