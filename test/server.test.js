import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import Database from "better-sqlite3";
import { createApp } from "../server.js";

const setupToken = "test-setup-token-with-at-least-thirty-two-characters";
const password = "Secure-test-password-2026!";
const dataDir = await mkdtemp(join(tmpdir(), "portfolio-cms-data-"));
const uploadDir = await mkdtemp(join(tmpdir(), "portfolio-cms-uploads-"));
const app = createApp({ dataDir, uploadDir, setupToken });
const server = app.listen(0, "127.0.0.1");

let baseUrl;
let cookie = "";
let csrfToken = "";

const request = async (path, options = {}) =>
  fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.headers ?? {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });

const updateCookie = (response) => {
  const setCookie = response.headers.getSetCookie()[0];
  if (setCookie) cookie = setCookie.split(";")[0];
};

const getCsrf = async () => {
  const response = await request("/api/auth/csrf");
  updateCookie(response);
  const body = await response.json();
  csrfToken = body.csrfToken;
};

before(async () => {
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  app.locals.close();
  await rm(dataDir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
});

test("admin setup, authentication, content updates, and persistence", async () => {
  const homepage = await request("/").then(async (response) => ({
    status: response.status,
    html: await response.text(),
  }));
  assert.equal(homepage.status, 200);
  assert.match(homepage.html, /href="\/admin"/);
  assert.equal((await request("/api/admin/analytics")).status, 401);
  assert.equal((await request("/api/admin/feedback")).status, 401);
  await fetch(baseUrl, { headers: { "User-Agent": "TestBot/1.0" } });

  for (const privatePath of [
    "/server.js",
    "/package.json",
    "/test/server.test.js",
    "/data/default-content.json",
  ]) {
    assert.equal(
      (await request(privatePath)).status,
      404,
      `${privatePath} should not be publicly served`,
    );
  }

  const initialStatus = await request("/api/auth/status").then((response) =>
    response.json(),
  );
  assert.equal(initialStatus.setupRequired, true);

  await getCsrf();
  const setupResponse = await request("/api/setup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Origin: baseUrl,
    },
    body: JSON.stringify({ setupToken, username: "portfolio-admin", password }),
  });
  assert.equal(setupResponse.status, 201);
  updateCookie(setupResponse);
  csrfToken = (await setupResponse.json()).csrfToken;

  const signedIn = await request("/api/auth/status").then((response) =>
    response.json(),
  );
  assert.equal(signedIn.authenticated, true);
  assert.equal(signedIn.username, "portfolio-admin");
  await request("/");

  const feedbackResponse = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ rating: 4, comment: "Clear and easy to explore." }),
  });
  assert.equal(feedbackResponse.status, 201);
  assert.match((await feedbackResponse.json()).message, /Thank you/);
  const invalidRating = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ rating: 6, comment: "" }),
  });
  assert.equal(invalidRating.status, 400);
  const invalidFeedbackOrigin = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.com",
    },
    body: JSON.stringify({ rating: 5, comment: "" }),
  });
  assert.equal(invalidFeedbackOrigin.status, 403);
  const overlongFeedback = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ rating: 5, comment: "x".repeat(501) }),
  });
  assert.equal(overlongFeedback.status, 400);
  const visitorFeedback = await request("/api/admin/feedback").then(
    (response) => response.json(),
  );
  assert.equal(visitorFeedback.count, 1);
  assert.equal(visitorFeedback.averageRating, 4);
  assert.deepEqual(visitorFeedback.submissions[0], {
    id: 1,
    rating: 4,
    comment: "Clear and easy to explore.",
    submittedAt: visitorFeedback.submissions[0].submittedAt,
  });
  assert.equal(
    Number.isInteger(visitorFeedback.submissions[0].submittedAt),
    true,
  );

  for (const event of ["cv_download", "project_click"]) {
    const eventResponse = await fetch(`${baseUrl}/api/analytics/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ event }),
    });
    assert.equal(eventResponse.status, 204);
  }
  const analytics = await request("/api/admin/analytics").then((response) =>
    response.json(),
  );
  assert.equal(analytics.today.pageViews, 1);
  assert.equal(analytics.today.cvDownloads, 1);
  assert.equal(analytics.today.projectClicks, 1);
  assert.equal(analytics.daily.length, 30);

  const invalidEvent = await fetch(`${baseUrl}/api/analytics/event`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ event: "email_address" }),
  });
  assert.equal(invalidEvent.status, 400);
  const crossOriginEvent = await fetch(`${baseUrl}/api/analytics/event`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.com",
    },
    body: JSON.stringify({ event: "project_click" }),
  });
  assert.equal(crossOriginEvent.status, 403);

  const original = await request("/api/content").then((response) =>
    response.json(),
  );
  const updatedContent = structuredClone(original.content);
  updatedContent.site.title = "Updated portfolio title";
  updatedContent.projects.items[0].title = "Featured app";
  updatedContent.projects.items[0].contribution =
    "Built the grade-entry and calculation experience.";
  updatedContent.projects.items[0].outcome =
    "Reduced repeated manual grade calculations.";
  updatedContent.projects.items[0].sourceUrl =
    "https://github.com/example/report-card";
  updatedContent.projects.items[0].linkLabel = "Open the app";
  updatedContent.projects.items.push({
    category: "New work",
    title: "New portfolio project",
    description: "A new project added through the CMS.",
    image: "images/projects/project1.png",
    alt: "New project preview",
    technologies: ["HTML", "CSS"],
    linkLabel: "View details",
    link: "https://example.com/project",
  });
  updatedContent.services.items.splice(1, 1);
  updatedContent.gallery.items.push({
    category: "Behind the scenes",
    title: "New gallery photo",
    image: "images/gallery/work.jpeg",
    alt: "A new gallery image",
  });
  updatedContent.marquee.items.push("Accessibility");
  updatedContent.tools.items = ["HTML", "CSS", "Accessibility"];
  updatedContent.visibility.gallery = false;
  updatedContent.profile.education.push({
    institution: "Example College",
    qualification: "Web Development",
    period: "2020–2022",
    detail: "Focused on frontend development.",
  });
  updatedContent.profile.experience.push({
    organization: "Example Studio",
    role: "Web Developer",
    period: "2023–2024",
    detail: "Built responsive client websites.",
  });
  const unauthorizedUpdate = await request("/api/content", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ content: updatedContent }),
  });
  assert.equal(unauthorizedUpdate.status, 403);

  const saveResponse = await request("/api/content", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Origin: baseUrl,
    },
    body: JSON.stringify({ content: updatedContent }),
  });
  assert.equal(saveResponse.status, 200);
  const savedContent = (await saveResponse.json()).content;
  assert.equal(savedContent.site.title, "Updated portfolio title");
  assert.equal(
    savedContent.projects.items.length,
    original.content.projects.items.length + 1,
  );
  assert.equal(savedContent.projects.items[0].linkLabel, "Open the app");
  assert.equal(
    savedContent.projects.items[0].contribution,
    "Built the grade-entry and calculation experience.",
  );
  assert.equal(
    savedContent.projects.items[0].outcome,
    "Reduced repeated manual grade calculations.",
  );
  assert.equal(
    savedContent.projects.items[0].sourceUrl,
    "https://github.com/example/report-card",
  );
  assert.equal(
    savedContent.services.items.length,
    original.content.services.items.length - 1,
  );
  assert.equal(
    savedContent.gallery.items.length,
    original.content.gallery.items.length + 1,
  );
  assert.equal(savedContent.marquee.items.at(-1), "Accessibility");
  assert.deepEqual(savedContent.tools.items, ["HTML", "CSS", "Accessibility"]);
  assert.equal(savedContent.visibility.gallery, false);
  assert.equal(
    savedContent.profile.education[0].institution,
    "Example College",
  );
  assert.equal(savedContent.profile.experience[0].role, "Web Developer");

  const uploadForm = new FormData();
  uploadForm.append(
    "file",
    new Blob([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    }),
    "portrait.png",
  );
  const uploadResponse = await request("/api/uploads", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken, Origin: baseUrl },
    body: uploadForm,
  });
  assert.equal(uploadResponse.status, 201);
  assert.match(
    (await uploadResponse.json()).url,
    /^\/uploads\/[a-f0-9]{32}\.png$/,
  );

  const logoutResponse = await request("/api/auth/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken, Origin: baseUrl },
  });
  assert.equal(logoutResponse.status, 204);
  cookie = "";

  await getCsrf();
  const loginResponse = await request("/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Origin: baseUrl,
    },
    body: JSON.stringify({ username: "portfolio-admin", password }),
  });
  assert.equal(loginResponse.status, 200);
  updateCookie(loginResponse);
  const loginBody = await loginResponse.json();
  csrfToken = loginBody.csrfToken;
  assert.equal(loginBody.username, "portfolio-admin");

  const storedContent = await request("/api/content").then((response) =>
    response.json(),
  );
  assert.equal(storedContent.content.projects.items[0].title, "Featured app");
  assert.equal(
    storedContent.content.projects.items.length,
    original.content.projects.items.length + 1,
  );
  assert.equal(
    storedContent.content.projects.items.at(-1).title,
    "New portfolio project",
  );
  assert.equal(storedContent.content.visibility.gallery, false);
});

test("configured owner credentials sign in directly without account setup", async () => {
  const ownerDataDir = await mkdtemp(
    join(tmpdir(), "portfolio-cms-owner-data-"),
  );
  const ownerUploadDir = await mkdtemp(
    join(tmpdir(), "portfolio-cms-owner-uploads-"),
  );
  const ownerApp = createApp({
    dataDir: ownerDataDir,
    uploadDir: ownerUploadDir,
    ownerUsername: "site-owner",
    ownerPassword: "Secure-owner-password-2026!",
  });
  const ownerServer = ownerApp.listen(0, "127.0.0.1");

  try {
    await new Promise((resolve) => ownerServer.once("listening", resolve));
    const ownerBaseUrl = `http://127.0.0.1:${ownerServer.address().port}`;
    let ownerCookie = "";
    const ownerRequest = async (path, options = {}) =>
      fetch(`${ownerBaseUrl}${path}`, {
        ...options,
        headers: {
          ...(options.headers ?? {}),
          ...(ownerCookie ? { Cookie: ownerCookie } : {}),
        },
      });
    const csrfResponse = await ownerRequest("/api/auth/csrf");
    ownerCookie = csrfResponse.headers.getSetCookie()[0].split(";")[0];
    let ownerCsrfToken = (await csrfResponse.json()).csrfToken;

    const initialStatus = await ownerRequest("/api/auth/status").then(
      (response) => response.json(),
    );
    assert.equal(initialStatus.setupRequired, false);
    assert.equal(initialStatus.setupConfigured, false);

    const invalidLogin = await ownerRequest("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": ownerCsrfToken,
        Origin: ownerBaseUrl,
      },
      body: JSON.stringify({
        username: "site-owner",
        password: "wrong-password",
      }),
    });
    assert.equal(invalidLogin.status, 401);

    const loginResponse = await ownerRequest("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": ownerCsrfToken,
        Origin: ownerBaseUrl,
      },
      body: JSON.stringify({
        username: "site-owner",
        password: "Secure-owner-password-2026!",
      }),
    });
    assert.equal(loginResponse.status, 200);
    ownerCookie = loginResponse.headers.getSetCookie()[0].split(";")[0];
    ownerCsrfToken = (await loginResponse.json()).csrfToken;

    const signedIn = await ownerRequest("/api/auth/status").then((response) =>
      response.json(),
    );
    assert.equal(signedIn.authenticated, true);
    assert.equal(signedIn.username, "site-owner");
    assert.equal(ownerApp.locals.isAdminConfigured(), true);

    const setupResponse = await ownerRequest("/api/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": ownerCsrfToken,
        Origin: ownerBaseUrl,
      },
      body: JSON.stringify({ setupToken, username: "another-admin", password }),
    });
    assert.equal(setupResponse.status, 403);
  } finally {
    await new Promise((resolve, reject) =>
      ownerServer.close((error) => (error ? reject(error) : resolve())),
    );
    ownerApp.locals.close();
    await rm(ownerDataDir, { recursive: true, force: true });
    await rm(ownerUploadDir, { recursive: true, force: true });
  }
});

test("content validation rejects scriptable image paths", async () => {
  const { content } = await request("/api/content").then((response) =>
    response.json(),
  );
  content.hero.portraitSrc = "javascript:alert(1)";
  const response = await request("/api/content", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Origin: baseUrl,
    },
    body: JSON.stringify({ content }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /image URL/);

  content.hero.portraitSrc = "images/profile/noel.jpeg";
  content.projects.items[0].sourceUrl = "javascript:alert(1)";
  const sourceResponse = await request("/api/content", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Origin: baseUrl,
    },
    body: JSON.stringify({ content }),
  });
  assert.equal(sourceResponse.status, 400);
  assert.match((await sourceResponse.json()).error, /HTTPS/);
});

test("existing CMS data is migrated without losing the admin or saved content", async () => {
  const legacyDataDir = await mkdtemp(
    join(tmpdir(), "portfolio-cms-legacy-data-"),
  );
  const legacyUploadDir = await mkdtemp(
    join(tmpdir(), "portfolio-cms-legacy-uploads-"),
  );
  const database = new Database(join(legacyDataDir, "cms.sqlite"));
  const legacyContent = JSON.parse(
    await readFile(
      new URL("../data/default-content.json", import.meta.url),
      "utf8",
    ),
  );
  legacyContent.site.title = "Existing custom portfolio";
  delete legacyContent.visibility;
  delete legacyContent.profile;
  for (const project of legacyContent.projects.items) delete project.linkLabel;
  database.exec(`
    CREATE TABLE admins (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      csrf_hash TEXT NOT NULL,
      admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE content (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      data_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  database
    .prepare(
      "INSERT INTO admins (id, username, password_hash, created_at) VALUES (1, ?, ?, ?)",
    )
    .run("existing-admin", "existing-password-hash", Date.now());
  database
    .prepare(
      "INSERT INTO sessions (token_hash, csrf_hash, admin_id, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run("old-session", "old-csrf-hash", 1, Date.now() + 60_000);
  database
    .prepare("INSERT INTO content (id, data_json, updated_at) VALUES (1, ?, ?)")
    .run(JSON.stringify(legacyContent), Date.now());
  database.close();

  const migratedApp = createApp({
    dataDir: legacyDataDir,
    uploadDir: legacyUploadDir,
    setupToken,
  });
  assert.equal(migratedApp.locals.isAdminConfigured(), true);
  migratedApp.locals.close();

  const migratedDatabase = new Database(join(legacyDataDir, "cms.sqlite"));
  const stored = JSON.parse(
    migratedDatabase.prepare("SELECT data_json FROM content WHERE id = 1").get()
      .data_json,
  );
  assert.equal(stored.site.title, "Existing custom portfolio");
  assert.equal(stored.visibility.gallery, true);
  assert.deepEqual(stored.profile.education, []);
  assert.deepEqual(stored.profile.experience, []);
  assert.equal(stored.projects.items[0].linkLabel, "View project");
  assert.equal(
    migratedDatabase.prepare("SELECT COUNT(*) AS count FROM sessions").get()
      .count,
    0,
  );
  assert.equal(
    migratedDatabase.prepare("SELECT username FROM admins WHERE id = 1").get()
      .username,
    "existing-admin",
  );
  migratedDatabase.close();
  await rm(legacyDataDir, { recursive: true, force: true });
  await rm(legacyUploadDir, { recursive: true, force: true });
});
