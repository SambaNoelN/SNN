# Samba Noel — Portfolio

A responsive portfolio with a password-protected content manager built with HTML, CSS, vanilla JavaScript, Node.js, Express, and SQLite.

## Run locally

Use Node.js 22.13 or newer.

```sh
npm ci
cp .env.example .env
```

Set `CMS_SETUP_TOKEN` in `.env` to a new random value of at least 32 characters. Generate one with:

```sh
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'
```

Start the site and open the printed local address:

```sh
npm start
```

Visit `/admin` and use the one-time setup token to create your admin username and password. After setup, remove `CMS_SETUP_TOKEN` from the environment. The CMS uses an HTTP-only session cookie, CSRF checks, rate-limited sign-in, and a password hash; no admin credentials are stored in the repository.

## Content manager

Use **Admin login** in the site navigation to open the CMS. The editor manages all public page copy and links, page sections, services, projects, gallery photos, skills, tools, contact details, social links, CV, and footer. Add, edit, remove, and reorder collection items; hide or show entire sections without deleting their content. Images and PDFs can be uploaded from the editor.

Content is saved in SQLite and appears on the public site after saving. The current contact form is still a front-end demo; it does not send or store messages. The page layout and visual theme are maintained in CSS rather than edited in the CMS.

## Deploying to a custom host

Run the app with `npm start` on Node.js 22.13 or newer. The app serves the portfolio, CMS, and API from one origin. Configure:

- `NODE_ENV=production` to enable secure admin cookies.
- `CMS_SETUP_TOKEN` for initial account creation; remove it from the environment after setup.
- `DATA_DIR` and `UPLOAD_DIR` as writable, **persistent** directories. The default paths are `./data` and `./uploads`. Back up the SQLite database and uploads together.
- `TRUST_PROXY=1` only when the app is behind a single trusted HTTPS reverse proxy.

Use HTTPS in production. If your host has ephemeral storage, attach a persistent volume for both directories before relying on CMS updates. The CMS does not support multiple Node processes sharing local SQLite files and uploaded files; run one app instance unless you move storage to a shared service.

Run the automated CMS checks with:

```sh
npm test
```
