const menuButton = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");
const themeButton = document.querySelector(".theme-toggle");
const siteHeader = document.querySelector(".site-header");
const profileToggle = document.querySelector(".profile-toggle");
const profilePanel = document.querySelector("#profile-panel");
const welcomeCard = document.querySelector("#welcome-card");
const feedbackCard = document.querySelector("#feedback-card");
const feedbackForm = document.querySelector("#visitor-feedback-form");
const feedbackStatus = document.querySelector("#visitor-feedback-status");
const storedTheme = localStorage.getItem("portfolio-theme");
let sessionStorageUsable = true;

const sessionValue = (key) => {
  if (!sessionStorageUsable) return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch (error) {
    sessionStorageUsable = false;
    console.warn("Could not read this visit's temporary state.", error);
    return null;
  }
};

const setSessionValue = (key, value) => {
  if (!sessionStorageUsable) return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch (error) {
    sessionStorageUsable = false;
    console.warn("Could not save this visit's temporary state.", error);
  }
};

if (storedTheme === "light" || storedTheme === "dark") {
  document.documentElement.dataset.theme = storedTheme;
}

const updateThemeButton = (theme) => {
  const isDark = theme === "dark";
  themeButton.textContent = isDark ? "Light mode" : "Dark mode";
  themeButton.setAttribute(
    "aria-label",
    isDark ? "Switch to light theme" : "Switch to dark theme",
  );
};

updateThemeButton(document.documentElement.dataset.theme);

menuButton.addEventListener("click", () => {
  const isOpen = menuButton.getAttribute("aria-expanded") === "true";
  menuButton.setAttribute("aria-expanded", String(!isOpen));
  menuButton.textContent = isOpen ? "Menu" : "Close";
  navLinks.classList.toggle("is-open", !isOpen);
});

navLinks.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    navLinks.classList.remove("is-open");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.textContent = "Menu";
    setProfilePanelOpen(false);
  });
});

const closeMenu = () => {
  navLinks.classList.remove("is-open");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.textContent = "Menu";
};

const setProfilePanelOpen = (isOpen) => {
  profilePanel.hidden = !isOpen;
  profileToggle.setAttribute("aria-expanded", String(isOpen));
};

siteHeader.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "mouse") setProfilePanelOpen(true);
});

siteHeader.addEventListener("pointerleave", () => {
  if (!siteHeader.contains(document.activeElement)) setProfilePanelOpen(false);
});

siteHeader.addEventListener("focusout", (event) => {
  if (
    !siteHeader.contains(event.relatedTarget) &&
    !siteHeader.matches(":hover")
  ) {
    setProfilePanelOpen(false);
  }
});
profileToggle.addEventListener("click", () => {
  setProfilePanelOpen(true);
  if (window.matchMedia("(max-width: 767px)").matches) closeMenu();
});
profilePanel.querySelector(".profile-close").addEventListener("click", () => {
  setProfilePanelOpen(false);
  profileToggle.focus();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeMenu();
    setProfilePanelOpen(false);
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".site-header")) {
    closeMenu();
    setProfilePanelOpen(false);
  }
});

document.addEventListener("click", (event) => {
  const link =
    event.target instanceof Element
      ? event.target.closest("[data-track-event]")
      : null;
  if (!link || window.location.protocol === "file:") return;
  fetch("/api/analytics/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: link.dataset.trackEvent }),
    keepalive: true,
  }).catch((error) =>
    console.warn("Could not record this portfolio interaction.", error),
  );
});

const welcomeShownKey = "portfolio-welcome-shown";
const feedbackDismissedKey = "portfolio-feedback-dismissed";
const feedbackSubmittedKey = "portfolio-feedback-submitted";
const activeTimeKey = "portfolio-active-time";
const feedbackDelay = 5 * 60 * 1000;
const storedActiveTime = Number(sessionValue(activeTimeKey));
let activeTime =
  Number.isFinite(storedActiveTime) && storedActiveTime > 0
    ? storedActiveTime
    : 0;
let lastStoredActiveTime = activeTime;
let lastActivityTime = performance.now();
let wasVisible = !document.hidden;
let feedbackIsComplete = sessionValue(feedbackSubmittedKey) === "true";
let feedbackWasDismissed = sessionValue(feedbackDismissedKey) === "true";

const dismissWelcome = () => {
  welcomeCard.hidden = true;
};

if (sessionValue(welcomeShownKey) !== "true") {
  welcomeCard.hidden = false;
  setSessionValue(welcomeShownKey, "true");
  window.setTimeout(dismissWelcome, 60_000);
}
welcomeCard
  .querySelector(".visitor-card-close")
  .addEventListener("click", dismissWelcome);

feedbackCard
  .querySelector(".visitor-card-close")
  .addEventListener("click", () => {
    feedbackCard.hidden = true;
    feedbackWasDismissed = true;
    setSessionValue(feedbackDismissedKey, "true");
  });

const showFeedbackCard = () => {
  if (!feedbackIsComplete && !feedbackWasDismissed) feedbackCard.hidden = false;
};

const updateVisibleTime = () => {
  const now = performance.now();
  if (wasVisible) activeTime += now - lastActivityTime;
  lastActivityTime = now;
  wasVisible = !document.hidden;
  if (activeTime - lastStoredActiveTime >= 5000) {
    setSessionValue(activeTimeKey, String(Math.floor(activeTime)));
    lastStoredActiveTime = activeTime;
  }
  if (activeTime >= feedbackDelay) showFeedbackCard();
};

document.addEventListener("visibilitychange", updateVisibleTime);
window.setInterval(updateVisibleTime, 1000);
if (activeTime >= feedbackDelay) showFeedbackCard();

feedbackForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!feedbackForm.reportValidity()) return;

  const submitButton = feedbackForm.querySelector("button[type='submit']");
  const fields = new FormData(feedbackForm);
  submitButton.disabled = true;
  feedbackStatus.classList.remove("is-error");
  feedbackStatus.textContent = "Sending your feedback…";

  try {
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({
        rating: Number(fields.get("rating")),
        comment: fields.get("comment"),
      }),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || `Request failed (${response.status}).`);

    feedbackIsComplete = true;
    setSessionValue(feedbackSubmittedKey, "true");
    feedbackForm.replaceChildren();
    feedbackStatus.textContent = "Thank you — your feedback means a lot.";
    feedbackForm.append(feedbackStatus);
    window.setTimeout(() => {
      feedbackCard.hidden = true;
    }, 5000);
  } catch (error) {
    feedbackStatus.classList.add("is-error");
    feedbackStatus.textContent = `Your feedback could not be sent. ${error.message}`;
    submitButton.disabled = false;
  }
});

window.matchMedia("(min-width: 768px)").addEventListener("change", (event) => {
  if (event.matches) closeMenu();
});

themeButton.addEventListener("click", () => {
  const isDark = document.documentElement.dataset.theme === "dark";
  const theme = isDark ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("portfolio-theme", theme);
  updateThemeButton(theme);
});

document.querySelector(".contact-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const note = form.querySelector(".form-note");

  if (!form.reportValidity()) return;

  const email = form.dataset.contactEmail;
  if (!email) {
    note.textContent =
      "Direct email is not configured yet. Please use another contact option.";
    return;
  }
  const fields = new FormData(form);
  const subject = `Portfolio inquiry from ${fields.get("name")}`;
  const body = `Name: ${fields.get("name")}\nEmail: ${fields.get("email")}\n\n${fields.get("message")}`;
  note.textContent =
    "Your email app should open with the message ready to review and send.";
  window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
});

document.querySelector("#year").textContent = new Date().getFullYear();
