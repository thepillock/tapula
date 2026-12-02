# Tapula: handover notes

A self-hosted, 7taps-style micro-learning app. Editors build lessons as a series of swipeable cards; learners open a public link and swipe through on their phone; editors see per-lesson stats.

- **Repo:** `github.com/thepillock/tapula`
- **Images:** `ghcr.io/thepillock/tapula:latest` (live) and `ghcr.io/thepillock/tapula:test` (test)
- **Runs on:** Docker on an Unraid server, behind Nginx Proxy Manager Plus (NPM+)

This file sums up the work done so far in claude.ai chats, so a new Claude Code session can pick up where it left off.

---

## Working rules (please follow)

1. **Never push straight to `main`.** Commit and push all changes to the `test` branch.
2. **Release only when asked.** When the owner says "release", merge `test` into `main` and push.
3. After a push, GitHub Actions builds the image (about a minute). The owner then clicks **Apply update** on the matching Unraid container and tests it there.
4. Keep the server dependency-free (no npm packages) unless there's a strong reason and the owner agrees.
5. Update this file and `README.md` when a decision or feature changes.

---

## History

1. **Prototype ("Tapdeck")** was first built as a claude.ai artifact: card editor, swipe player, HTML export. It was dropped as the main route because on claude.ai, people who only view a page can't save anything back (so no anonymous stats), and learners must sign in to open a link. It's kept for reference only: https://claude.ai/artifact/R1YswdMwWNiVsbCKS2Ko8E
2. **Tapula (self-hosted)** replaced it: Node server, SQLite, login-protected editor, public lesson links, anonymous viewer stats, Docker setup for Unraid.
3. **Docker permission fix:** Unraid creates appdata folders as root, which caused an `EACCES` error on startup. The image now runs as `PUID:PGID` (default `99:100`, Unraid's nobody:users), and the entrypoint changes the data folder's owner to match when it starts.
4. **Accounts:** one admin plus editor accounts.
5. **Text-to-speech:** a Speech block backed by a self-hosted Kokoro-FastAPI container.
6. **Bug fixes and player features:**
   - Fixed: full-card images hid the text colour choice; quiz/poll panels blended into photo backgrounds; the delete-confirmation button overflowed.
   - Added: quizzes/polls can require an answer before moving on; quizzes/polls can let learners change their answer; the progress bar can be clicked to jump to any card already reached.
7. **Live/test split and CI:** added a `test` branch and a GitHub Actions workflow that builds and publishes images to GHCR on every push.
8. **Variables:** per-lesson text/number/boolean variables, `${name}` in text, a Button block whose actions change values, and per-block display rules (all/any).
9. **Branching:** button actions can go to any card (replacing the old "go to next card" checkbox). Back retraces the learner's route, and stats count cards actually seen.
10. **Card rules and locks:** cards can have display rules (hidden cards are skipped) and a "No swiping forward" option so learners must use a button.
11. **Editor tabs:** the settings panel was split into Blocks / Card / Lesson tabs, and background images moved from a "fill" image block to the card's own settings.
12. **Scoring:** rules can compare two variables, and quiz/poll answers can change variables (for result cards picked by the totals).
13. **Multi-tenancy:** tenants (clients/brands) with platform admins, tenant admins and course creators. See "Accounts and security".

---

## Architecture

- **Server:** a single Node.js server file (`server.js`), **Node >= 22.13**, **no npm dependencies**.
- **Database:** Node's built-in SQLite (`node:sqlite`), file `DATA_DIR/tapula.db` (WAL mode).
- **Uploads:** stored on disk in `DATA_DIR/uploads`. Uploaded files that no lesson uses are cleaned up a day after upload (on server start or when a lesson is deleted).
- **Front end:** plain HTML/CSS/JS in `public/` (`admin.*` editor and stats, `player.*` swipe player, `login.html`, `message.html`).
- **Other repo files:** `Dockerfile`, `docker-entrypoint.sh`, `docker-compose.yml`, `package.json`, `README.md`, `.github/workflows/docker.yml`.

### Routes

| Path | Who | What |
|---|---|---|
| `/admin` | signed-in users | Library, editor, stats, users, tenants (by role) |
| `/l/<id>` | anyone | Swipe player for a **published** lesson (drafts and disabled tenants return 404; `?preview` lets a signed-in user who can see the lesson preview it without tracking) |
| `/media/<id>` | anyone | Uploaded images, video and audio (supports range requests) |
| `/api/track` | player | Anonymous view, progress, quiz and listening events (rate-limited) |
| `/healthz` | monitoring | Returns `ok` |

### Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | required on first run | Creates the admin account on first run |
| `ADMIN_USERNAME` | `admin` | Admin username on first run |
| `PUBLIC_URL` | derived from request | Base URL for share links and link previews |
| `PORT` | `3000` | Listen port |
| `DATA_DIR` | `./data` (`/data` in Docker) | Database, uploads, session key |
| `MAX_UPLOAD_MB` | `100` | Max size per uploaded file |
| `TRUST_PROXY` | `true` | Trust `X-Forwarded-*` from the reverse proxy |
| `TTS_URL` | | Base URL of the Kokoro-FastAPI server |
| `TTS_MODEL` | `kokoro` | Model name sent to the TTS API |
| `TTS_API_KEY` | | Optional bearer token for the TTS API |
| `PUID` / `PGID` | `99` / `100` | User/group the container runs as |

Checked against `server.js` on 2026-11-30.

---

## Accounts and security

- **Tenants** (`tenants` table: id, name, disabled) hold lessons, users and uploads (`tenant_id` on `courses`, `users`, `media`).
- Roles (`users.role`):
  - `platform`: platform admin, `tenant_id` NULL. Sees and edits everything, manages tenants and all users, moves lessons between tenants. Several are allowed.
  - `tenant_admin`: own tenant only. Views lessons and stats, previews, publishes/unpublishes, exports HTML, manages its tenant's admins and creators. Can't edit, delete, duplicate or reset stats. Shown as "Admin" to tenant users.
  - `creator`: own tenant only. Creates, edits, publishes and deletes lessons; sees stats. No user management.
- Permission helpers in `server.js`: `isPlatform`, `canSeeCourse`, `canEditCourse`, `canEditLessons`, `canManageUsers`, `canSeeUser`. Every lesson/stats/user/upload route checks them. Anything outside the user's tenant returns **404**, never 403, so tenants can't learn about each other. `/api/tenants` is 404 for non-platform users.
- Tenant users see platform admins as "Platform team" in "last edited by" (`nameMap(viewer)`).
- Uploads and generated audio take the tenant of the lesson being edited (`/api/media?course=<id>`, `course` in the TTS body). Saving a lesson rejects media ids from another tenant unless the lesson already used them (`foreignMedia`). Moving a lesson moves its media too.
- A disabled tenant: its users can't sign in (sessions are also rejected), its lessons 404 and aren't tracked. Deleting a tenant needs its exact name and removes its lessons, stats, users (media is then garbage-collected).
- Safety: can't change/disable/delete yourself; the last active platform admin can't be disabled, demoted or deleted; a tenant admin can't remove their tenant's last active tenant admin. Changing role/tenant ends that user's sessions.
- Usernames are global and unique (`[a-z0-9._@-]{2,64}`); the owner uses `name@company` by convention.
- Migration (on start, idempotent): `admin` -> `platform`; `editor` -> `creator`; editors/lessons/media without a tenant go into a tenant called "Default".
- Passwords are stored as **scrypt** hashes; sessions are held on the server.
- On first run, a platform admin is created from `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
- New users and reset accounts get a temporary password and **must change it on first sign-in**.
- Forgotten password: `node server.js reset-password <user> <pw>` on the server.

## Text-to-speech

- Kokoro-FastAPI runs as a separate container (`ghcr.io/remsky/kokoro-fastapi-cpu`, port `8880`). The owner may switch to the GPU image later.
- Tapula calls it at `TTS_URL` using the OpenAI-compatible API (`/audio/voices`, `/audio/speech`).
- Audio is generated **once** and saved as lesson media, so learners never talk to Kokoro. Live and test containers share the same Kokoro instance.

## Stats

- Each browser gets an anonymous random ID in `localStorage`. Stats count browsers, not people.
- Recorded: views, furthest card reached, completion, which cards each viewer saw (`seen` table, by card id), the first answer to each quiz, and the highest percentage of each recording played.
- The "How far people got" chart counts viewers who **saw** each card. Viewers recorded before `seen` existed fall back to cards `0..furthest`.

---

## Features

**Library**
- Platform admins get a tenant filter (remembered in `localStorage` `tapula_tenant`), the tenant name on each lesson, and a move (⇄) button. New lessons go into the filtered tenant, or a picker asks.
- Tenant admins get Preview, Stats, Publish/Unpublish, Link and Export (⤓) instead of Edit/Delete. `#edit-<id>` redirects them to stats.

**Editor**
- Settings panel tabs: **Blocks** (the card's content), **Card N** (background colour/image, overlay, text colour, shadow, no swiping forward, display rules, move/duplicate/delete), **Lesson** (variables, accent colour). The chosen tab is remembered (`localStorage` `tapula_ed_tab`).
- Card blocks: heading, text, image, video, speech, quiz, poll, button link, action button.
- Card background image is `card.image` (a media id). Older lessons used an image block with `fill: true`: the editor moves it to `card.image` on open, and the player still reads the old form. `mediaIdsIn`, link previews and Export all include `card.image`.
- Lesson variables panel (name, type, starting value). Renaming a variable updates its `${name}` uses; deleting one removes the rules/actions that use it.
- Drag to reorder, autosave, Draft/Live toggle, untracked preview, standalone HTML export.
- Shows who last edited each lesson.

**Speech block**
- Title, script (up to 5000 characters), voice (grouped by language, UK English first, default `bf_emma`), speed, sample playback, generate/regenerate.
- Warns when the audio is out of date with the script. Can upload a recording instead.
- Options: show transcript, play automatically.

**Variables**
- Stored in the lesson JSON:
  - `variables: [{ id, name, type: 'text'|'number'|'boolean', initial }]` (cleaned by `sanitizeVariables` in `server.js`).
  - Any block may have `show: { match: 'all'|'any', rules: [{ v: <variable id>, op, value }] }`.
  - Button block: `{ type: 'button', label, actions: [...] }`. Each action is a variable change `{ v, op, value }` or a jump `{ go: 'next' | 'end' | <card id> }`. At most one jump; changes run first. The old `next: true` is migrated to `{ go: 'next' }` by the editor and still honoured by the player.
- A rule may have `vs: <variable id>` to compare against another variable (same type) instead of `value`.
- Quiz/poll blocks may have `optActions: [[{ v, op, value }], ...]`, lined up with `options`. They run when the learner answers. Changing an answer (allowChange) first reverses the previous answer's add/subtract/toggle. Restored answers don't re-run them.
  - "Start again" / "Start over" un-answer these quizzes (and clear their saved answers), so the score can be rebuilt. Quizzes without answer actions keep their answers as before.
- Rule ops: number `eq ne lt le gt ge`; text `is not has empty filled` (case-insensitive); boolean `true false`. Action ops: number `set add sub`; text `set`; boolean `true false toggle`.
- `${name}` works in headings, text, captions, quiz text, button/link labels and speech titles/transcripts (not in generated audio). Unknown names are left as typed; values are escaped.
- The engine is `Vars()` in `player.js`. It updates text and shows/hides blocks in place (no card rebuild). Hidden "must answer" quizzes don't block.
- Values are saved per browser in `localStorage` (`tapula_vars_<lessonId>`) and reset by "Start over" and "Start again". They're not sent to the server or shown in stats.

**Branching**
- Jump targets are card ids, so reordering cards keeps links. A deleted target is ignored by the player and shown as "(deleted card)" in the editor.
- The player keeps the learner's route (`path`). Back pops it; going to a card already on the route truncates it, like browser history. Saved as `tapula_path_<lessonId>` (card ids); seen cards as `tapula_seen_<lessonId>` (these are the clickable progress-bar segments).
- The "must answer" lock only checks the current card, so jumping past a required question doesn't trap the learner.
- Swiping forward goes to the next *visible* card, so branches can be built with card display rules instead of rejoin buttons.

**Card rules and locks**
- A card may have `show` (same shape as blocks) and `lock: true`.
- Hidden cards get `display:none` in the strip and progress bar, and are left out of "3 / 7". Next/Back/swipe skip them. A button's explicit jump can still land on one, and the current card never hides itself when variables change.
- `lock`: ›, swipe, →, forward progress-bar clicks and the quiz sheet's Continue are blocked (toast: "Choose an option to continue"). Back and buttons still work. The editor warns if a locked card has no jump button.
- The editor canvas and thumbnails show every block with starting values; blocks with rules get an "if" badge.

**Player**
- Touch swipe, mouse drag and keyboard navigation. Phone mockup on landscape/desktop screens.
- Resumes where the viewer left off. Open Graph tags for link previews.
- Quiz/poll feedback appears in a pop-up sheet with Close and Continue buttons. A question can turn the pop-up off (`noSheet: true`): the answer is just highlighted, and any feedback (or "Correct!"/"Not quite.") shows on the card. Optional "must answer to continue" and "can change answer".
- Clickable progress bar to jump to any card already reached.
- Custom audio player with a seek bar; audio and video pause on swipe.

**Stats page**
- Viewers, visits, completion rate, average progress, per-card reach funnel, new viewers per day (last 30 days), listening per recording, quiz answer breakdowns, recent viewers.

---

## Deployment

### CI

`.github/workflows/docker.yml` builds on every push:

| Branch | Image | Unraid container |
|---|---|---|
| `main` | `ghcr.io/thepillock/tapula:latest` | `tapula` (live) |
| `test` | `ghcr.io/thepillock/tapula:test` | `tapula-test` |

Each build is also tagged `<tag>-<sha>` for rollback.

### Unraid

- Live container `tapula`: port `3000`, `/data` → `/mnt/user/appdata/tapula`.
- Test container `tapula-test`: its own host port (e.g. `3001`), its own data folder (`/mnt/user/appdata/tapula-test`) and its own `ADMIN_PASSWORD`.
- NPM+ proxy host per container, SSL on, and `client_max_body_size 200m;` under Advanced so video uploads aren't cut off.
- Updates: wait for the Actions build, then **Apply update** in Unraid.

### Backups

Copy the data folder. Because SQLite runs in WAL mode, stop the container first or use `sqlite3 tapula.db ".backup out.db"`.

---

## Known notes and limits

- Video: MP4 (H.264/AAC) plays everywhere; WebM fails on older iPhones; MOV is reliable only in Safari.
- Private windows or cleared storage show up as new viewers.
- If the repo is private, the GHCR package must still be pullable by Unraid: either keep the package's visibility **Public** (GitHub → Packages → tapula → Package settings) or sign Unraid in to `ghcr.io` with a token that has `read:packages`.

---

## Ideas not yet built

- QR code on the share dialog
- Per-tenant branding (logo, default accent colour, own share-link domain); per-tenant quotas
- Lesson collections / courses made of several lessons
- Exporting stats as CSV
