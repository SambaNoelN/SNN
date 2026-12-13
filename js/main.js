const menuButton = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");
const themeButton = document.querySelector(".theme-toggle");
const siteHeader = document.querySelector(".site-header");
const profileToggle = document.querySelector(".profile-toggle");
const profilePanel = document.querySelector("#profile-panel");
const storedTheme = localStorage.getItem("portfolio-theme");

if (storedTheme === "light" || storedTheme === "dark") {
  document.documentElement.dataset.theme = storedTheme;
}

const updateThemeButton = (theme) => {
  const isDark = theme === "dark";
  themeButton.textContent = isDark ? "Light mode" : "Dark mode";
  themeButton.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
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
  if (!siteHeader.contains(event.relatedTarget) && !siteHeader.matches(":hover")) {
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
  const link = event.target instanceof Element ? event.target.closest("[data-track-event]") : null;
  if (!link || window.location.protocol === "file:") return;
  fetch("/api/analytics/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event: link.dataset.trackEvent }),
    keepalive: true
  }).catch((error) => console.warn("Could not record this portfolio interaction.", error));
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
    note.textContent = "Direct email is not configured yet. Please use another contact option.";
    return;
  }
  const fields = new FormData(form);
  const subject = `Portfolio inquiry from ${fields.get("name")}`;
  const body = `Name: ${fields.get("name")}\nEmail: ${fields.get("email")}\n\n${fields.get("message")}`;
  note.textContent = "Your email app should open with the message ready to review and send.";
  window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
});

document.querySelector("#year").textContent = new Date().getFullYear();
