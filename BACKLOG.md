# Backlog

Work that is understood well enough to start without further investigation. Items are ordered by the impact of leaving them undone, not by effort. Each one names the files it touches and ends with a "Done when" line. Open GitHub issues are mirrored here so this file is the single working queue; close the issue in the same PR that finishes the item. Remove an item once the release that carries it has shipped.

## B-1 · Convert announcement templates to single-brace placeholders

- **Status:** open
- **Size:** S
- **Touches:** saved announcement templates (Messages > Existing templates) and file templates (served by `GET /users/announce-files`). These live in the deployment's data, not in this repository.
- **Why:** custom content only accepts single-brace placeholders such as `{username}`. Templates written with `{{ … }}` are rejected when the email is built (`email.go`, the `sTemplate.Template` call in `construct`), so sending them fails with a 500 and nobody is emailed. Seen on 2026-11-28 with the "new movie" template (double braces near character 109). The `service_issue` file template uses `{{ date }}` and `{{ server_name }}` and will fail the same way.
- **Risk:** placeholders that look similar are not interchangeable. Check each one against the variables listed by `GET /users/announce-vars` rather than converting by search and replace, and preview every template with a real recipient before saving.
- **Done when:** every saved and file template previews without an error, and a test announcement sent from each one arrives.

## B-2 · Migrate golang-jwt from v3 to v5 (issue #58)

- **Status:** open
- **Size:** M
- **Touches:** `go.mod`, `auth.go`, `views.go`, `api-users.go`, `api-userpage.go`, and the tests `api_user_setup_test.go` and `auth_request_boundary_test.go`.
- **Why:** `github.com/golang-jwt/jwt` v3.2.2 signs and checks every administrator and user session. v3 is unmaintained and has a Dependabot alert with no patched v3 release.
- **Risk:** this is the authentication path. v5 changes claim validation and error types, so a careless migration can lock everyone out or, worse, accept tokens it should reject. Do it as its own PR, keep the existing token lifetime and refresh behaviour, and test both administrator login paths and user page login before deploying.
- **Done when:** `go.mod` requires `github.com/golang-jwt/jwt/v5`, v3 is gone from `go.sum`, all tests pass, issue #58 is closed, and administrator and user sign-in plus token refresh work on a test instance.

## B-3 · Point the updater at this fork's releases (issue #56)

- **Status:** open
- **Size:** M
- **Touches:** `updater.go` (`baseURL = "https://builds.hrfee.pw"` at line 25, and the tag lookup that uses it), `updater_http_test.go`, `updater_version_test.go`, `updater_docker_test.go`.
- **Why:** update checks still query upstream jfa-go's build server, so the fork can report upstream releases as available or fail its checks. Production has `[updates] enabled = true`. No polling or 404s appeared in the last 72 hours of production logs on 2026-11-28, unlike when the issue was filed, so confirm what the updater actually does in Docker mode before changing it. The issue also asks for an audit of other upstream traces (config defaults, hardcoded URLs, branding strings).
- **Done when:** update checks query the GitHub Releases API for `jay739/omnifin`, compare against the running version correctly, tests cover a newer, equal and older release, no `hrfee.pw` URL remains in the Go code, and issue #56 is closed with any other upstream traces listed or fixed.

## B-4 · Find the cause of the spurious "Unauthorized" toast (issue #55)

- **Status:** open
- **Size:** S
- **Touches:** `ts/admin.ts` (the 30-second `setInterval` in `login.onLogin` that reloads invites, accounts, Jellyfin status and the activity widget), `ts/modules/common.ts` (the 401 handler at about line 103 that shows `error401Unauthorized`).
- **Why:** administrators see an "Unauthorized" toast roughly 30 to 45 seconds after a successful login, which reads as a broken session. The malformed `\users\count` URL the issue mentions has since been fixed. The root cause is still unconfirmed. Note that a restart of the container legitimately produces 401s from an already-open tab until it refreshes its token, so reproduce on a fresh login, not after a deploy.
- **Done when:** the request that returns 401 after login is identified from the browser network log and the server log, the cause is fixed, no toast appears during several minutes after a fresh login, and issue #55 is closed.

## B-5 · Modernize the npm build toolchain (issue #60)

- **Status:** open
- **Size:** L
- **Touches:** `package.json`, `package-lock.json`, `Makefile` (the `mjml`, minification and CSS steps), `scripts/` build helpers.
- **Why:** `npm audit` reported 64 findings on 2026-11-28 (3 critical, 44 high, 17 moderate), up from about 48 when the issue was filed. They sit in build-time chains inherited from jfa-go: `mjml` (fix only in 5.0.0-alpha), `html-minifier` (no fixed version, consider `html-minifier-terser`), `request` (deprecated), and `http-auth` to `uuid`. Runtime exposure is limited because none of it ships in the binary, but the count keeps security alerts noisy.
- **Risk:** these tools generate the email templates and the served HTML. Compare the built `build/data` output before and after each upgrade rather than trusting a green build, and remember `scripts/missing-colors.js` already needs Node 20 or newer.
- **Done when:** critical and high findings are cleared or each remaining one is documented as unfixable, `make all` output is unchanged apart from intended differences, the UI tests pass, and issue #60 is closed.

## B-6 · Return a clear error for invalid template placeholders

- **Status:** open
- **Size:** S
- **Touches:** `email.go` (`construct`, where custom content is templated), `api-users.go` (`Announce`, the `ANNOUNCE_SEND` error mapping), and the place the announce error is shown in `ts/modules/accounts.ts`.
- **Why:** a template mistake is reported as a generic 500, so an administrator cannot tell a broken template from a server fault. The log line already knows the template name and the problem.
- **Done when:** sending a template with `{{ … }}` returns a 400 that names the template and says to use single braces, the page shows that message, and a test covers it.

## B-7 · Remove unused npm packages

- **Status:** open
- **Size:** XS
- **Touches:** `package.json`, `package-lock.json`.
- **Why:** `uncss` (its only Makefile call is commented out), `lodash`, `fs-cheerio` and `live-server` are not referenced in `ts/`, `scripts/` or the `Makefile`. They add install time and audit noise, so this is a cheap first step towards B-5. `browserslist` has no direct reference either but may be read by the CSS tooling, so confirm before removing it.
- **Done when:** the unused packages are removed, `npm ci` and `make all` succeed, and the UI tests pass.

## B-8 · Fix the malformed JSON tag on LabelsDTO

- **Status:** open
- **Size:** XS
- **Touches:** `models.go` (`LabelsDTO`, the tag `json:'labels"` with mismatched quotes).
- **Why:** Go ignores the malformed tag, so `GET /users/labels` returns `{"Labels": [...]}` instead of `{"labels": [...]}`, which disagrees with the rest of the API and its Swagger description. `go vet` also reports it.
- **Risk:** nothing in this repository reads that response, but fixing the tag changes the field name for any external script that does. Mention it in the release notes.
- **Done when:** the tag reads `json:"labels"`, `GET /users/labels` returns `labels`, and `go vet` no longer reports it.

## B-9 · Confirm the small-screen sidebar fix and close issue #74

- **Status:** open
- **Size:** XS
- **Touches:** none expected. The fix is already in `css/omnifin.css` (`.of-menu-toggle` in the `max-width: 1023px` block) and `ts/admin.ts` (`SidebarNavigation`).
- **Why:** the issue reports no menu control and blocked navigation below 1024px. The v1.6 redesign added a Menu toggle, and on 2026-11-28 a 390px-wide check of v1.7 showed the Menu button and no horizontal scrolling. The issue was never closed.
- **Done when:** every navigation item can be reached through the Menu button at 390px, 768px and 1000px widths in both themes, and issue #74 is closed with a note on what fixed it.
