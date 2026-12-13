import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import multer from "multer";
import rateLimit from "express-rate-limit";
import Database from "better-sqlite3";

const root = fileURLToPath(new URL(".", import.meta.url));
const defaultContent = JSON.parse(
  readFileSync(join(root, "data/default-content.json"), "utf8"),
);
const scryptAsync = promisify(scrypt);
const sessionLifetime = 8 * 60 * 60 * 1000;
const keyLength = 64;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function hashToken(value) {
  return createHash("sha256").update(value).digest("hex");
}

function equalText(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, keyLength, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$16384$8$1$${salt.toString("hex")}$${Buffer.from(derived).toString("hex")}`;
}

async function verifyPassword(password, encoded) {
  const [algorithm, n, r, p, saltHex, derivedHex] = encoded.split("$");
  if (algorithm !== "scrypt" || !saltHex || !derivedHex) return false;
  const expected = Buffer.from(derivedHex, "hex");
  const actual = Buffer.from(
    await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    }),
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function cleanText(value, label, maxLength = 500) {
  if (typeof value !== "string")
    throw new HttpError(400, `${label} must be text.`);
  const clean = value.trim();
  if (clean.length > maxLength)
    throw new HttpError(400, `${label} is too long.`);
  return clean;
}

function cleanPassword(value, label) {
  if (typeof value !== "string" || value.length > 200)
    throw new HttpError(400, `${label} is invalid.`);
  return value;
}

function cleanHref(value, label) {
  const clean = cleanText(value, label, 2048);
  if (clean && !/^(https:\/\/|mailto:|#)/i.test(clean)) {
    throw new HttpError(
      400,
      `${label} must be an HTTPS, email, or page-anchor link.`,
    );
  }
  return clean;
}

function cleanImage(value, label) {
  const clean = cleanText(value, label, 2048);
  const localAsset = /^images\/[A-Za-z0-9._/-]+$/.test(clean);
  const upload = /^\/uploads\/[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(clean);
  if (clean && !localAsset && !upload && !/^https:\/\//i.test(clean)) {
    throw new HttpError(
      400,
      `${label} must be an image URL or a path inside the portfolio.`,
    );
  }
  if (clean.split("/").includes(".."))
    throw new HttpError(400, `${label} contains an invalid path.`);
  return clean;
}

function cleanFile(value, label) {
  const clean = cleanText(value, label, 2048);
  const localFile = /^documents\/[A-Za-z0-9._/-]+$/.test(clean);
  const upload = /^\/uploads\/[A-Za-z0-9_-]+\.pdf$/i.test(clean);
  if (clean && !localFile && !upload && !/^https:\/\//i.test(clean)) {
    throw new HttpError(
      400,
      `${label} must be a PDF URL or a path inside the portfolio.`,
    );
  }
  if (clean.split("/").includes(".."))
    throw new HttpError(400, `${label} contains an invalid path.`);
  return clean;
}

function requireObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, `${label} must be an object.`);
  }
  return value;
}

function requireArray(value, label, maxItems = 40) {
  if (!Array.isArray(value) || value.length > maxItems)
    throw new HttpError(
      400,
      `${label} must be a list of up to ${maxItems} items.`,
    );
  return value;
}

function mergeDefaults(defaultValue, savedValue) {
  if (Array.isArray(defaultValue)) {
    if (savedValue === undefined) return defaultValue;
    return Array.isArray(savedValue)
      ? savedValue.map((item, index) =>
          index < defaultValue.length
            ? mergeDefaults(defaultValue[index], item)
            : item,
        )
      : savedValue;
  }
  if (defaultValue && typeof defaultValue === "object") {
    if (savedValue === undefined) return defaultValue;
    if (
      !savedValue ||
      typeof savedValue !== "object" ||
      Array.isArray(savedValue)
    )
      return savedValue;
    return Object.fromEntries(
      Object.entries(defaultValue).map(([key, value]) => [
        key,
        mergeDefaults(value, savedValue[key]),
      ]),
    );
  }
  return savedValue === undefined ? defaultValue : savedValue;
}

function validateContent(value) {
  const data = requireObject(value, "Content");
  const site = requireObject(data.site, "Site settings");
  const visibility = requireObject(data.visibility, "Section visibility");
  const navigation = requireObject(data.navigation, "Navigation");
  const hero = requireObject(data.hero, "Home section");
  const about = requireObject(data.about, "About section");
  const profile = requireObject(data.profile, "Profile details");
  const services = requireObject(data.services, "Services section");
  const projects = requireObject(data.projects, "Projects section");
  const gallery = requireObject(data.gallery, "Gallery section");
  const marquee = requireObject(data.marquee, "Skills strip");
  const tools = requireObject(data.tools, "Tools section");
  const contact = requireObject(data.contact, "Contact section");
  const footer = requireObject(data.footer, "Footer");

  const text = (input, label, max = 500) => cleanText(input, label, max);
  const textList = (input, label, maxItems = 40) =>
    requireArray(input, label, maxItems).map((item, index) =>
      text(item, `${label} item ${index + 1}`, 200),
    );
  const visibilityKeys = [
    "hero",
    "about",
    "services",
    "projects",
    "marquee",
    "gallery",
    "tools",
    "contact",
  ];
  const validatedVisibility = Object.fromEntries(
    visibilityKeys.map((key) => {
      if (typeof visibility[key] !== "boolean")
        throw new HttpError(400, `Visibility for ${key} must be on or off.`);
      return [key, visibility[key]];
    }),
  );

  return {
    site: {
      title: text(site.title, "Page title", 120),
      description: text(site.description, "Page description", 300),
      brand: text(site.brand, "Brand name", 100),
      footerBrand: text(site.footerBrand, "Footer brand", 100),
      footerInitials: text(site.footerInitials, "Footer initials", 30),
    },
    visibility: validatedVisibility,
    navigation: {
      about: text(navigation.about, "About navigation label", 60),
      work: text(navigation.work, "Work navigation label", 60),
      gallery: text(navigation.gallery, "Gallery navigation label", 60),
      tools: text(navigation.tools, "Tools navigation label", 60),
      contact: text(navigation.contact, "Contact navigation label", 60),
      admin: text(navigation.admin, "Admin navigation label", 60),
    },
    hero: {
      eyebrow: text(hero.eyebrow, "Home introduction", 160),
      title: text(hero.title, "Home heading", 240),
      intro: text(hero.intro, "Home description", 1000),
      cta: text(hero.cta, "Home button", 80),
      portraitSrc: cleanImage(hero.portraitSrc, "Portrait image"),
      portraitAlt: text(hero.portraitAlt, "Portrait description", 200),
      cvLabel: text(hero.cvLabel, "CV button", 80),
      cvUrl: cleanFile(hero.cvUrl, "CV file"),
    },
    about: {
      label: text(about.label, "About label", 80),
      title: text(about.title, "About heading", 240),
      paragraphs: textList(about.paragraphs, "About paragraphs", 8).map(
        (item, index) => text(item, `About paragraph ${index + 1}`, 1200),
      ),
    },
    profile: {
      intro: text(profile.intro, "Profile introduction", 800),
      education: requireArray(profile.education, "Education", 12).map(
        (item, index) => {
          const education = requireObject(item, `Education entry ${index + 1}`);
          return {
            institution: text(
              education.institution,
              `Education entry ${index + 1} institution`,
              160,
            ),
            qualification: text(
              education.qualification,
              `Education entry ${index + 1} qualification`,
              160,
            ),
            period: text(
              education.period,
              `Education entry ${index + 1} period`,
              80,
            ),
            detail: text(
              education.detail,
              `Education entry ${index + 1} detail`,
              800,
            ),
          };
        },
      ),
      experience: requireArray(profile.experience, "Work experience", 12).map(
        (item, index) => {
          const experience = requireObject(
            item,
            `Work experience entry ${index + 1}`,
          );
          return {
            organization: text(
              experience.organization,
              `Work experience entry ${index + 1} organization`,
              160,
            ),
            role: text(
              experience.role,
              `Work experience entry ${index + 1} role`,
              160,
            ),
            period: text(
              experience.period,
              `Work experience entry ${index + 1} period`,
              80,
            ),
            detail: text(
              experience.detail,
              `Work experience entry ${index + 1} detail`,
              800,
            ),
          };
        },
      ),
    },
    services: {
      label: text(services.label, "Services label", 80),
      items: requireArray(services.items, "Services", 20).map((item, index) => {
        const service = requireObject(item, `Service ${index + 1}`);
        return {
          title: text(service.title, `Service ${index + 1} title`, 120),
          description: text(
            service.description,
            `Service ${index + 1} description`,
            800,
          ),
        };
      }),
    },
    projects: {
      label: text(projects.label, "Projects label", 80),
      title: text(projects.title, "Projects heading", 240),
      intro: text(projects.intro, "Projects description", 1000),
      items: requireArray(projects.items, "Projects", 30).map((item, index) => {
        const project = requireObject(item, `Project ${index + 1}`);
        return {
          category: text(project.category, `Project ${index + 1} category`, 80),
          title: text(project.title, `Project ${index + 1} title`, 140),
          description: text(
            project.description,
            `Project ${index + 1} description`,
            1000,
          ),
          image: cleanImage(project.image, `Project ${index + 1} image`),
          alt: text(project.alt, `Project ${index + 1} image description`, 240),
          contribution: text(
            project.contribution ?? "",
            `Project ${index + 1} contribution`,
            800,
          ),
          outcome: text(
            project.outcome ?? "",
            `Project ${index + 1} outcome`,
            800,
          ),
          technologies: textList(
            project.technologies,
            `Project ${index + 1} technologies`,
            16,
          ),
          linkLabel: text(
            project.linkLabel,
            `Project ${index + 1} link label`,
            80,
          ),
          link: cleanHref(project.link, `Project ${index + 1} link`),
          sourceUrl: (() => {
            const url = cleanHref(
              project.sourceUrl ?? "",
              `Project ${index + 1} source URL`,
            );
            if (url && !/^https:\/\//i.test(url)) {
              throw new HttpError(
                400,
                `Project ${index + 1} source URL must be an HTTPS URL.`,
              );
            }
            return url;
          })(),
        };
      }),
    },
    gallery: {
      label: text(gallery.label, "Gallery label", 80),
      title: text(gallery.title, "Gallery heading", 240),
      intro: text(gallery.intro, "Gallery description", 1000),
      items: requireArray(gallery.items, "Gallery", 40).map((item, index) => {
        const photo = requireObject(item, `Gallery photo ${index + 1}`);
        return {
          category: text(
            photo.category,
            `Gallery photo ${index + 1} category`,
            100,
          ),
          title: text(photo.title, `Gallery photo ${index + 1} title`, 140),
          image: cleanImage(photo.image, `Gallery photo ${index + 1} image`),
          alt: text(
            photo.alt,
            `Gallery photo ${index + 1} image description`,
            240,
          ),
        };
      }),
    },
    marquee: { items: textList(marquee.items, "Skills strip", 24) },
    tools: {
      label: text(tools.label, "Tools label", 80),
      title: text(tools.title, "Tools heading", 240),
      items: textList(tools.items, "Tools", 24),
    },
    contact: {
      label: text(contact.label, "Contact label", 80),
      title: text(contact.title, "Contact heading", 240),
      intro: text(contact.intro, "Contact description", 1000),
      email: (() => {
        const email = text(contact.email, "Contact email", 254);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          throw new HttpError(
            400,
            "Contact email must be a valid email address.",
          );
        return email;
      })(),
      nameLabel: text(contact.nameLabel, "Name field label", 80),
      emailLabel: text(contact.emailLabel, "Email field label", 80),
      messageLabel: text(contact.messageLabel, "Message field label", 80),
      submitLabel: text(contact.submitLabel, "Message button", 80),
      formNote: text(contact.formNote, "Form status", 300),
      socialLinks: requireArray(contact.socialLinks, "Social links", 12).map(
        (item, index) => {
          const social = requireObject(item, `Social link ${index + 1}`);
          return {
            label: text(social.label, `Social link ${index + 1} label`, 60),
            url: cleanHref(social.url, `Social link ${index + 1} URL`),
          };
        },
      ),
    },
    footer: {
      cvLabel: text(footer.cvLabel, "Footer CV link", 80),
      backToTop: text(footer.backToTop, "Back-to-top link", 80),
    },
  };
}

function readCookie(request, name) {
  const cookies = request.headers.cookie?.split(";") ?? [];
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() === name)
      return cookie.slice(separator + 1).trim();
  }
  return "";
}

function createSession(
  database,
  response,
  adminId = null,
  secureCookies = false,
) {
  const token = randomBytes(32).toString("base64url");
  const csrf = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + sessionLifetime;
  database
    .prepare(
      "INSERT INTO sessions (token_hash, csrf_token, admin_id, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run(hashToken(token), csrf, adminId, expiresAt);
  response.cookie("cms_session", token, {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "strict",
    path: "/",
    maxAge: sessionLifetime,
  });
  return csrf;
}

function createApp(options = {}) {
  const dataDir = resolve(
    options.dataDir ?? process.env.DATA_DIR ?? join(root, "data"),
  );
  const uploadDir = resolve(
    options.uploadDir ?? process.env.UPLOAD_DIR ?? join(root, "uploads"),
  );
  const setupToken = options.setupToken ?? process.env.CMS_SETUP_TOKEN ?? "";
  const ownerUsername =
    options.ownerUsername ?? process.env.CMS_ADMIN_USERNAME ?? "";
  const ownerPassword =
    options.ownerPassword ?? process.env.CMS_ADMIN_PASSWORD ?? "";
  const secureCookies =
    options.secureCookies ?? process.env.NODE_ENV === "production";
  if (Boolean(ownerUsername) !== Boolean(ownerPassword)) {
    throw new Error(
      "Set both CMS_ADMIN_USERNAME and CMS_ADMIN_PASSWORD, or leave both unset.",
    );
  }
  if (
    ownerUsername &&
    (!/^[A-Za-z0-9._-]{3,64}$/.test(ownerUsername.trim()) ||
      ownerPassword.length < 12 ||
      ownerPassword.length > 200)
  ) {
    throw new Error(
      "CMS_ADMIN_USERNAME must be 3–64 letters, numbers, dots, dashes, or underscores, and CMS_ADMIN_PASSWORD must be 12–200 characters.",
    );
  }
  const ownerCredentials = ownerUsername
    ? { username: ownerUsername.trim(), password: ownerPassword }
    : null;
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(uploadDir, { recursive: true });

  const database = new Database(join(dataDir, "cms.sqlite"));
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      csrf_token TEXT NOT NULL,
      admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS content (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      data_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS analytics_daily (
      day TEXT NOT NULL,
      metric TEXT NOT NULL CHECK (metric IN ('page_view', 'cv_download', 'project_click')),
      count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
      PRIMARY KEY (day, metric)
    );
    CREATE TABLE IF NOT EXISTS visitor_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      submitted_at INTEGER NOT NULL
    );
  `);
  const sessionColumns = database
    .pragma("table_info(sessions)")
    .map((column) => column.name);
  if (
    !sessionColumns.includes("csrf_token") &&
    sessionColumns.includes("csrf_hash")
  ) {
    database.exec(
      "ALTER TABLE sessions ADD COLUMN csrf_token TEXT; DELETE FROM sessions;",
    );
  }
  if (
    !database
      .pragma("table_info(sessions)")
      .some((column) => column.name === "csrf_token")
  ) {
    throw new Error("The CMS session table is missing its CSRF token column.");
  }
  database
    .prepare(
      "INSERT OR IGNORE INTO content (id, data_json, updated_at) VALUES (1, ?, ?)",
    )
    .run(JSON.stringify(defaultContent), Date.now());
  const savedContent = database
    .prepare("SELECT data_json FROM content WHERE id = 1")
    .get();
  const migratedContent = validateContent(
    mergeDefaults(defaultContent, JSON.parse(savedContent.data_json)),
  );
  database
    .prepare("UPDATE content SET data_json = ? WHERE id = 1")
    .run(JSON.stringify(migratedContent));

  const app = express();
  app.disable("x-powered-by");
  app.set(
    "trust proxy",
    options.trustProxy ?? (process.env.TRUST_PROXY === "1" ? 1 : false),
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", "https://cdn.jsdelivr.net"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          imgSrc: ["'self'", "data:", "https:"],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "https://cdn.jsdelivr.net"],
        },
      },
    }),
  );
  app.use(express.json({ limit: "256kb" }));

  const sessionFromRequest = (request) => {
    const token = readCookie(request, "cms_session");
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
    const session = database
      .prepare(
        "SELECT token_hash, csrf_token, admin_id, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?",
      )
      .get(hashToken(token), Date.now());
    if (session) request.cmsTokenHash = session.token_hash;
    return session ?? null;
  };

  const recordAnalyticsMetric = (metric) => {
    const day = new Date().toISOString().slice(0, 10);
    database
      .prepare(
        `
      INSERT INTO analytics_daily (day, metric, count) VALUES (?, ?, 1)
      ON CONFLICT(day, metric) DO UPDATE SET count = count + 1
    `,
      )
      .run(day, metric);
  };

  const shouldTrackPublicRequest = (request) => {
    const userAgent = request.get("user-agent") ?? "";
    if (
      /bot|crawler|spider|slurp|preview|facebookexternalhit|pingdom|uptimerobot/i.test(
        userAgent,
      )
    )
      return false;
    return !sessionFromRequest(request)?.admin_id;
  };

  const requireSameOrigin = (request) => {
    const origin = request.get("origin");
    if (!origin) return;
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new HttpError(403, "This request could not be verified.");
    }
    if (originHost !== request.get("host"))
      throw new HttpError(403, "This request could not be verified.");
  };

  const requireCsrf = (request, _response, next) => {
    try {
      requireSameOrigin(request);
      const session = sessionFromRequest(request);
      const csrf = request.get("x-csrf-token") ?? "";
      if (
        !session ||
        !/^[A-Za-z0-9_-]{40,50}$/.test(csrf) ||
        !equalText(session.csrf_token, csrf)
      ) {
        throw new HttpError(
          403,
          "Your session expired. Refresh the page and try again.",
        );
      }
      request.cmsSession = session;
      next();
    } catch (error) {
      next(error);
    }
  };

  const requireAdmin = (request, _response, next) => {
    if (!request.cmsSession?.admin_id)
      return next(new HttpError(401, "Please sign in to continue."));
    next();
  };

  const requireAdminSession = (request, _response, next) => {
    const session = sessionFromRequest(request);
    if (!session?.admin_id)
      return next(new HttpError(401, "Please sign in to continue."));
    request.cmsSession = session;
    next();
  };

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_request, response) =>
      response
        .status(429)
        .json({ error: "Too many sign-in attempts. Try again in 15 minutes." }),
  });
  const analyticsEventLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_request, response) =>
      response
        .status(429)
        .json({ error: "Too many analytics events. Try again later." }),
  });
  const feedbackLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_request, response) =>
      response
        .status(429)
        .json({
          error: "Too many feedback submissions. Please try again later.",
        }),
  });

  app.get("/api/auth/status", (request, response) => {
    const session = sessionFromRequest(request);
    const adminExists = Boolean(
      database.prepare("SELECT id FROM admins LIMIT 1").get(),
    );
    response.set("Cache-Control", "no-store").json({
      setupRequired: !adminExists && !ownerCredentials,
      setupConfigured: !ownerCredentials && setupToken.length >= 32,
      authenticated: Boolean(session?.admin_id),
      username: session?.admin_id
        ? (database
            .prepare("SELECT username FROM admins WHERE id = ?")
            .get(session.admin_id)?.username ?? "")
        : "",
    });
  });

  app.get("/api/auth/csrf", (request, response) => {
    const session = sessionFromRequest(request);
    if (session) {
      const token = readCookie(request, "cms_session");
      const csrf = request.query.token;
      return response
        .set("Cache-Control", "no-store")
        .json({ csrfToken: session.csrf_token });
    }
    database
      .prepare("DELETE FROM sessions WHERE expires_at <= ?")
      .run(Date.now());
    const csrfToken = createSession(database, response, null, secureCookies);
    response.set("Cache-Control", "no-store").json({ csrfToken });
  });

  app.post(
    "/api/setup",
    loginLimiter,
    requireCsrf,
    async (request, response) => {
      if (ownerCredentials)
        throw new HttpError(
          403,
          "Account setup is disabled while owner credentials are configured.",
        );
      if (database.prepare("SELECT id FROM admins LIMIT 1").get())
        throw new HttpError(409, "Admin setup has already been completed.");
      if (setupToken.length < 32)
        throw new HttpError(
          503,
          "Set CMS_SETUP_TOKEN to a random value of at least 32 characters before creating the admin account.",
        );
      const body = requireObject(request.body, "Setup details");
      const username = cleanText(body.username, "Username", 64);
      const password = cleanPassword(body.password, "Password");
      if (!/^[A-Za-z0-9._-]{3,64}$/.test(username))
        throw new HttpError(
          400,
          "Use 3–64 letters, numbers, dots, dashes, or underscores for the username.",
        );
      if (password.length < 12)
        throw new HttpError(
          400,
          "Choose a password with at least 12 characters.",
        );
      if (
        typeof body.setupToken !== "string" ||
        !equalText(body.setupToken, setupToken)
      ) {
        throw new HttpError(403, "The one-time setup token is incorrect.");
      }
      const passwordHash = await hashPassword(password);
      if (database.prepare("SELECT id FROM admins LIMIT 1").get()) {
        throw new HttpError(409, "Admin setup has already been completed.");
      }
      const result = database
        .prepare(
          "INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)",
        )
        .run(username, passwordHash, Date.now());
      const tokenHash = request.cmsTokenHash;
      if (tokenHash)
        database
          .prepare("DELETE FROM sessions WHERE token_hash = ?")
          .run(tokenHash);
      const csrfToken = createSession(
        database,
        response,
        Number(result.lastInsertRowid),
        secureCookies,
      );
      response.status(201).json({ username, csrfToken });
    },
  );

  app.post(
    "/api/auth/login",
    loginLimiter,
    requireCsrf,
    async (request, response) => {
      const body = requireObject(request.body, "Sign-in details");
      const username = cleanText(body.username, "Username", 64);
      const password = cleanPassword(body.password, "Password");
      let admin;
      if (ownerCredentials) {
        if (
          !equalText(username, ownerCredentials.username) ||
          !equalText(password, ownerCredentials.password)
        ) {
          throw new HttpError(401, "The username or password is incorrect.");
        }
        admin = database
          .prepare(
            "SELECT id, username, password_hash FROM admins WHERE id = 1",
          )
          .get();
        if (
          !admin ||
          admin.username !== ownerCredentials.username ||
          !(await verifyPassword(
            ownerCredentials.password,
            admin.password_hash,
          ))
        ) {
          const passwordHash = await hashPassword(ownerCredentials.password);
          database
            .prepare(
              `
          INSERT INTO admins (id, username, password_hash, created_at) VALUES (1, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET username = excluded.username, password_hash = excluded.password_hash
        `,
            )
            .run(ownerCredentials.username, passwordHash, Date.now());
          admin = database
            .prepare("SELECT id, username FROM admins WHERE id = 1")
            .get();
        }
      } else {
        admin = database
          .prepare(
            "SELECT id, username, password_hash FROM admins WHERE username = ?",
          )
          .get(username);
        const accepted = await verifyPassword(
          password,
          admin?.password_hash ?? (await hashPassword("invalid-login")),
        );
        if (!admin || !accepted)
          throw new HttpError(401, "The username or password is incorrect.");
      }
      if (request.cmsTokenHash)
        database
          .prepare("DELETE FROM sessions WHERE token_hash = ?")
          .run(request.cmsTokenHash);
      const csrfToken = createSession(
        database,
        response,
        admin.id,
        secureCookies,
      );
      response
        .set("Cache-Control", "no-store")
        .json({ username: admin.username, csrfToken });
    },
  );

  app.post(
    "/api/auth/logout",
    requireCsrf,
    requireAdmin,
    (request, response) => {
      database
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .run(request.cmsTokenHash);
      response.clearCookie("cms_session", {
        httpOnly: true,
        secure: secureCookies,
        sameSite: "strict",
        path: "/",
      });
      response.status(204).end();
    },
  );

  app.post(
    "/api/auth/password",
    requireCsrf,
    requireAdmin,
    async (request, response) => {
      const body = requireObject(request.body, "Password details");
      const currentPassword = cleanPassword(
        body.currentPassword,
        "Current password",
      );
      const newPassword = cleanPassword(body.newPassword, "New password");
      const admin = database
        .prepare("SELECT id, password_hash FROM admins WHERE id = ?")
        .get(request.cmsSession.admin_id);
      if (
        !admin ||
        !(await verifyPassword(currentPassword, admin.password_hash))
      )
        throw new HttpError(403, "The current password is incorrect.");
      if (newPassword.length < 12)
        throw new HttpError(
          400,
          "Choose a password with at least 12 characters.",
        );
      database
        .prepare("UPDATE admins SET password_hash = ? WHERE id = ?")
        .run(await hashPassword(newPassword), admin.id);
      database.prepare("DELETE FROM sessions WHERE admin_id = ?").run(admin.id);
      const csrfToken = createSession(
        database,
        response,
        admin.id,
        secureCookies,
      );
      response.json({ csrfToken, message: "Password updated." });
    },
  );

  app.get("/api/content", (_request, response) => {
    const record = database
      .prepare("SELECT data_json, updated_at FROM content WHERE id = 1")
      .get();
    response.set("Cache-Control", "no-store").json({
      content: validateContent(
        mergeDefaults(defaultContent, JSON.parse(record.data_json)),
      ),
      updatedAt: record.updated_at,
    });
  });

  app.post(
    "/api/analytics/event",
    analyticsEventLimiter,
    (request, response) => {
      if (!request.get("origin"))
        throw new HttpError(403, "This request could not be verified.");
      requireSameOrigin(request);
      if (!shouldTrackPublicRequest(request)) return response.status(204).end();

      const body = requireObject(request.body, "Analytics event");
      const event = body.event;
      if (event !== "cv_download" && event !== "project_click") {
        throw new HttpError(400, "The analytics event is not supported.");
      }
      recordAnalyticsMetric(event);
      response.status(204).end();
    },
  );

  app.post("/api/feedback", feedbackLimiter, (request, response) => {
    if (!request.get("origin"))
      throw new HttpError(403, "This request could not be verified.");
    requireSameOrigin(request);
    const body = requireObject(request.body, "Feedback");
    if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
      throw new HttpError(400, "Choose a rating from 1 to 5 stars.");
    }
    const comment = body.comment ?? "";
    if (typeof comment !== "string" || comment.length > 500) {
      throw new HttpError(
        400,
        "Feedback notes must be 500 characters or fewer.",
      );
    }
    database
      .prepare(
        "INSERT INTO visitor_feedback (rating, comment, submitted_at) VALUES (?, ?, ?)",
      )
      .run(body.rating, comment.trim(), Date.now());
    response.status(201).json({ message: "Thank you for your feedback." });
  });

  app.get("/api/admin/feedback", requireAdminSession, (_request, response) => {
    const summary = database
      .prepare(
        "SELECT COUNT(*) AS count, AVG(rating) AS averageRating FROM visitor_feedback",
      )
      .get();
    const submissions = database
      .prepare(
        `
      SELECT id, rating, comment, submitted_at AS submittedAt
      FROM visitor_feedback
      ORDER BY submitted_at DESC, id DESC
      LIMIT 50
    `,
      )
      .all();
    response.set("Cache-Control", "no-store").json({
      count: summary.count,
      averageRating:
        summary.averageRating === null
          ? null
          : Number(summary.averageRating.toFixed(1)),
      submissions,
    });
  });

  app.get("/api/admin/analytics", requireAdminSession, (_request, response) => {
    const today = new Date().toISOString().slice(0, 10);
    const firstDay = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const rows = database
      .prepare(
        "SELECT day, metric, count FROM analytics_daily WHERE day >= ? AND day <= ?",
      )
      .all(firstDay, today);
    const countsByDay = new Map();
    for (const row of rows) {
      const daily = countsByDay.get(row.day) ?? {
        pageViews: 0,
        cvDownloads: 0,
        projectClicks: 0,
      };
      if (row.metric === "page_view") daily.pageViews = row.count;
      if (row.metric === "cv_download") daily.cvDownloads = row.count;
      if (row.metric === "project_click") daily.projectClicks = row.count;
      countsByDay.set(row.day, daily);
    }
    const daily = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(
        Date.parse(`${firstDay}T00:00:00Z`) + index * 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);
      return {
        date,
        ...(countsByDay.get(date) ?? {
          pageViews: 0,
          cvDownloads: 0,
          projectClicks: 0,
        }),
      };
    });
    const totals = (days) =>
      days.reduce(
        (sum, day) => ({
          pageViews: sum.pageViews + day.pageViews,
          cvDownloads: sum.cvDownloads + day.cvDownloads,
          projectClicks: sum.projectClicks + day.projectClicks,
        }),
        { pageViews: 0, cvDownloads: 0, projectClicks: 0 },
      );

    response.set("Cache-Control", "no-store").json({
      today: totals(daily.slice(-1)),
      last7Days: totals(daily.slice(-7)),
      last30Days: totals(daily),
      daily,
    });
  });

  app.put("/api/content", requireCsrf, requireAdmin, (request, response) => {
    const body = requireObject(request.body, "Update");
    const content = validateContent(
      mergeDefaults(defaultContent, body.content),
    );
    database
      .prepare("UPDATE content SET data_json = ?, updated_at = ? WHERE id = 1")
      .run(JSON.stringify(content), Date.now());
    response.json({ content, updatedAt: Date.now() });
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 6 * 1024 * 1024, files: 1 },
  });

  app.post(
    "/api/uploads",
    requireCsrf,
    requireAdmin,
    upload.single("file"),
    async (request, response) => {
      const file = request.file;
      if (!file) throw new HttpError(400, "Choose a file to upload.");
      const mimeTypes = {
        "image/jpeg": {
          extension: "jpg",
          valid:
            file.buffer[0] === 0xff &&
            file.buffer[1] === 0xd8 &&
            file.buffer[2] === 0xff,
        },
        "image/png": {
          extension: "png",
          valid: file.buffer
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
        },
        "image/webp": {
          extension: "webp",
          valid:
            file.buffer.subarray(0, 4).toString() === "RIFF" &&
            file.buffer.subarray(8, 12).toString() === "WEBP",
        },
        "application/pdf": {
          extension: "pdf",
          valid: file.buffer.subarray(0, 5).toString() === "%PDF-",
        },
      };
      const detected = mimeTypes[file.mimetype];
      if (!detected?.valid)
        throw new HttpError(
          400,
          "Upload a valid JPEG, PNG, WebP image, or PDF.",
        );
      if (detected.extension === "pdf" && file.size > 4 * 1024 * 1024)
        throw new HttpError(413, "PDF files must be 4 MB or smaller.");
      const filename = `${randomBytes(16).toString("hex")}.${detected.extension}`;
      await mkdir(uploadDir, { recursive: true });
      await writeFile(join(uploadDir, filename), file.buffer, {
        flag: "wx",
        mode: 0o644,
      });
      response.status(201).json({ url: `/uploads/${filename}`, filename });
    },
  );

  app.use(
    "/uploads",
    express.static(uploadDir, {
      dotfiles: "deny",
      index: false,
      setHeaders(response) {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader(
          "Cache-Control",
          "public, max-age=31536000, immutable",
        );
      },
    }),
  );
  const servePortfolio = (request, response) => {
    response.once("finish", () => {
      if (
        request.method !== "GET" ||
        response.statusCode !== 200 ||
        !shouldTrackPublicRequest(request)
      )
        return;
      try {
        recordAnalyticsMetric("page_view");
      } catch (error) {
        console.error("Could not record the portfolio page view.", error);
      }
    });
    response.sendFile(join(root, "index.html"));
  };
  app.get("/", servePortfolio);
  app.get("/index.html", servePortfolio);
  app.get("/admin", (_request, response) =>
    response.sendFile(join(root, "admin.html")),
  );
  app.get("/admin/", (_request, response) =>
    response.sendFile(join(root, "admin.html")),
  );
  app.use("/api", (_request, response) =>
    response.status(404).json({ error: "API endpoint not found." }),
  );
  for (const directory of ["assets", "documents", "images", "js"]) {
    app.use(
      `/${directory}`,
      express.static(join(root, directory), { dotfiles: "deny", index: false }),
    );
  }
  app.use((_request, response) =>
    response.status(404).type("text").send("Page not found."),
  );

  app.use((error, _request, response, _next) => {
    if (error instanceof SyntaxError && "body" in error) {
      return response
        .status(400)
        .json({ error: "The request body must be valid JSON." });
    }
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return response
        .status(status)
        .json({
          error:
            status === 413
              ? "Files must be 6 MB or smaller."
              : "The upload could not be processed.",
        });
    }
    if (error instanceof HttpError)
      return response.status(error.status).json({ error: error.message });
    console.error("Request failed:", error);
    response
      .status(500)
      .json({ error: "Something went wrong. Please try again." });
  });

  app.locals.close = () => database.close();
  app.locals.isAdminConfigured = () =>
    Boolean(database.prepare("SELECT id FROM admins LIMIT 1").get());
  app.locals.isSetupConfigured = () => setupToken.length >= 32;
  app.locals.isOwnerCredentialsConfigured = () => Boolean(ownerCredentials);
  return app;
}

const scriptPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (scriptPath === fileURLToPath(import.meta.url)) {
  const app = createApp();
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, () => {
    console.log(`Portfolio and CMS are running at http://localhost:${port}`);
    if (
      !app.locals.isAdminConfigured() &&
      !app.locals.isSetupConfigured() &&
      !app.locals.isOwnerCredentialsConfigured()
    ) {
      console.error(
        "Set CMS_SETUP_TOKEN before opening /admin to create the first admin account.",
      );
    }
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () =>
      server.close(() => {
        app.locals.close();
        process.exit(0);
      }),
    );
  }
}

export { createApp };
