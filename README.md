# Samba Noel — Portfolio

A responsive portfolio with a password-protected content manager built with HTML, CSS, vanilla JavaScript, Node.js, Express, and SQLite.

## Run locally

Use Node.js 22.13 or newer.

```sh
npm ci
cp .env.example .env
```

For direct owner login, set both `CMS_ADMIN_USERNAME` and `CMS_ADMIN_PASSWORD` in `.env`. Use a 3–64 character username (letters, numbers, dots, dashes, or underscores) and a unique password of at least 12 characters. The login form will appear immediately; the first successful login securely creates the private admin record. These credentials stay outside the repository.

Alternatively, leave both owner variables empty and set `CMS_SETUP_TOKEN` to a new random value of at least 32 characters to use the one-time account setup form. Generate a setup token with:

```sh
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'
```

Start the site and open the printed local address:

```sh
npm start
```

Visit `/admin` and sign in with the owner credentials, or use the one-time setup token if you chose setup mode. The CMS uses an HTTP-only session cookie, CSRF checks, rate-limited sign-in, and a password hash; no admin credentials are stored in the repository.

## Content manager

Use **Admin login** in the site navigation to open the CMS. The editor manages all public page copy and links, page sections, services, projects, gallery photos, skills, tools, contact details, social links, CV, and footer. Optional education and work experience for the topbar profile panel are edited under **Home & about**. Add, edit, remove, and reorder collection items; hide or show entire sections without deleting their content. Images and PDFs can be uploaded from the editor.

Content is saved in SQLite and appears on the public site after saving. When a public email address is configured, the contact form prepares a message in the visitor’s email app; the app does not send or store messages. Add project contribution, outcome, and source repository links in the CMS when they are available. The page layout and visual theme are maintained in CSS rather than edited in the CMS.

The Admin overview includes daily aggregate homepage views and CV/project link clicks. It excludes authenticated admin visits and common crawlers, stores no visitor identifiers, and does not report unique people. Counts begin after analytics is enabled; earlier visits are not available.

Visitors see a brief welcome card when they first open the portfolio in a tab. After five minutes of visible browsing, a dismissible rating and optional comment card appears. Submissions are rate-limited and saved anonymously in SQLite for review under **Admin → Overview**; names, email addresses, and visitor identifiers are not collected. The comment field is limited to 500 characters, and visitors are asked not to include personal details.

## Deploying to a custom host

Run the app with `npm start` on Node.js 22.13 or newer. The app serves the portfolio, CMS, and API from one origin. Configure:

- `NODE_ENV=production` to enable secure admin cookies.
- `CMS_ADMIN_USERNAME` and `CMS_ADMIN_PASSWORD` for direct owner login, or `CMS_SETUP_TOKEN` for one-time account setup. Set both owner variables together; direct owner login disables account setup.
- `DATA_DIR` and `UPLOAD_DIR` as writable, **persistent** directories. The default paths are `./data` and `./uploads`. Back up the SQLite database and uploads together.
- `TRUST_PROXY=1` only when the app is behind a single trusted HTTPS reverse proxy.

Use HTTPS in production. If your host has ephemeral storage, attach a persistent volume for both directories before relying on CMS updates. The CMS does not support multiple Node processes sharing local SQLite files and uploaded files; run one app instance unless you move storage to a shared service.

Run the automated CMS checks with:

```sh
npm test
```
