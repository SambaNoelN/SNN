const authScreen = document.querySelector("#auth-screen");
const adminApp = document.querySelector("#admin-app");
const authAlert = document.querySelector("#auth-alert");
const loginForm = document.querySelector("#login-form");
const setupForm = document.querySelector("#setup-form");
const editorMain = document.querySelector("#editor-main");
const saveButton = document.querySelector("#save-button");
const saveStatus = document.querySelector("#save-status");

const pageDetails = {
  overview: [
    "Overview",
    "Your portfolio at a glance.",
    "A quick view of your public pages and the content you can manage.",
  ],
  site: [
    "Site & navigation",
    "Set the first impression.",
    "Update your page title, search description, brand, and navigation labels.",
  ],
  home: [
    "Home & about",
    "Tell people who you are.",
    "Shape your introduction, portrait, CV, and about section.",
  ],
  services: [
    "Services",
    "Make your offering clear.",
    "Add, remove, and edit the services you want to highlight.",
  ],
  projects: [
    "Projects",
    "Show your best work.",
    "Keep project descriptions, previews, links, and technology tags up to date.",
  ],
  gallery: [
    "Gallery",
    "Share a few moments.",
    "Manage your gallery images and captions.",
  ],
  skills: [
    "Skills & tools",
    "Keep your toolkit current.",
    "Update the skills strip and the tools listed on your portfolio.",
  ],
  contact: [
    "Contact & footer",
    "Make it easy to get in touch.",
    "Edit the contact section, social links, and footer.",
  ],
  visibility: [
    "Page sections",
    "Choose what employers see.",
    "Show or temporarily hide portfolio sections without deleting their content.",
  ],
  account: [
    "Password",
    "Keep your workspace secure.",
    "Choose a unique password with at least 12 characters.",
  ],
};

let csrfToken = "";
let siteContent = null;
let currentPage = "overview";
let hasUnsavedChanges = false;

const setAtPath = (object, path, value) => {
  const keys = path.split(".");
  const key = keys.pop();
  const target = keys.reduce((current, segment) => current[segment], object);
  target[key] = value;
};

const valueAtPath = (object, path) =>
  path.split(".").reduce((current, key) => current?.[key], object);

const element = (tagName, className = "", text) => {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const showAuthError = (message) => {
  authAlert.textContent = message;
  authAlert.hidden = false;
};

const setCsrfToken = (token) => {
  csrfToken = token;
};

const api = async (url, options = {}) => {
  const headers = new Headers(options.headers);
  if (csrfToken && options.method && options.method !== "GET")
    headers.set("X-CSRF-Token", csrfToken);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  if (response.status === 204) return null;
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server returned an unreadable response.");
  }
  if (!response.ok)
    throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
};

const markUnsaved = () => {
  hasUnsavedChanges = true;
  saveButton.hidden = false;
  saveStatus.textContent = "Unsaved changes";
};

const clearUnsaved = () => {
  hasUnsavedChanges = false;
  saveButton.hidden = true;
  saveStatus.textContent = "All changes saved";
};

window.addEventListener("beforeunload", (event) => {
  if (!hasUnsavedChanges) return;
  event.preventDefault();
  event.returnValue = "";
});

const heading = (page) => {
  const [title, eyebrow, description] = pageDetails[page];
  const wrapper = element("header", "editor-heading");
  wrapper.append(
    element("p", "admin-eyebrow", eyebrow),
    element("h1", "", title),
    element("p", "", description),
  );
  return wrapper;
};

const card = (title, description = "") => {
  const section = element("section", "editor-card");
  section.append(element("h2", "", title));
  if (description)
    section.append(element("p", "card-description", description));
  return section;
};

const textField = (container, path, label, options = {}) => {
  const field = element(
    "label",
    `editor-field${options.wide ? " is-wide" : ""}`,
  );
  field.append(element("span", "field-label", label));
  const input = element(options.multiline ? "textarea" : "input");
  input.value = Object.hasOwn(options, "value")
    ? options.value
    : (valueAtPath(siteContent, path) ?? "");
  if (options.type) input.type = options.type;
  if (options.rows) input.rows = options.rows;
  if (options.maxLength) input.maxLength = options.maxLength;
  input.autocomplete = options.autocomplete ?? "off";
  input.addEventListener("input", () => {
    if (options.onInput) options.onInput(input.value);
    else setAtPath(siteContent, path, input.value);
    markUnsaved();
  });
  field.append(input);
  if (options.hint) field.append(element("span", "editor-hint", options.hint));
  container.append(field);
  return input;
};

const toggleField = (container, path, label, description) => {
  const field = element("label", "visibility-toggle");
  const checkbox = element("input");
  checkbox.type = "checkbox";
  checkbox.checked = Boolean(valueAtPath(siteContent, path));
  checkbox.addEventListener("change", () => {
    setAtPath(siteContent, path, checkbox.checked);
    markUnsaved();
  });
  const copy = element("span", "visibility-copy");
  copy.append(element("strong", "", label), element("small", "", description));
  field.append(checkbox, copy);
  container.append(field);
};

const cardGrid = (title, description, fields) => {
  const section = card(title, description);
  const grid = element("div", "editor-grid");
  fields(grid);
  section.append(grid);
  editorMain.append(section);
};

const uploadField = (container, path, label, kind = "image") => {
  const wrapper = element("div", "editor-field is-wide");
  const value = textField(wrapper, path, `${label} path`, {
    hint: "You can use an existing image path or paste an HTTPS image URL.",
  });
  const filePreview = element("div", "upload-preview-wrap");
  if (kind === "pdf") {
    filePreview.append(element("span", "pdf-badge", "PDF"));
    const name = element(
      "span",
      "upload-preview-name",
      value.value.split("/").pop() || "No PDF selected",
    );
    value.addEventListener("input", () => {
      name.textContent = value.value.split("/").pop() || "No PDF selected";
    });
    filePreview.append(name);
  } else {
    const preview = element("img", "upload-preview");
    preview.alt = "";
    const validPreview = () =>
      /^https:\/\//i.test(value.value) ||
      /^(images\/|\/uploads\/)/.test(value.value);
    preview.hidden = !validPreview();
    if (validPreview()) preview.src = value.value;
    const name = element(
      "span",
      "upload-preview-name",
      value.value.split("/").pop() || "No image selected",
    );
    const updatePreview = () => {
      preview.hidden = !validPreview();
      if (validPreview()) preview.src = value.value;
      name.textContent = value.value.split("/").pop() || "No image selected";
    };
    value.addEventListener("input", updatePreview);
    filePreview.append(preview, name);
    filePreview.updatePreview = updatePreview;
  }
  wrapper.append(filePreview);
  const fileLabel = element("label", "editor-field");
  fileLabel.append(
    element("span", "field-label", `Upload ${label.toLowerCase()}`),
  );
  const picker = element("input");
  picker.type = "file";
  picker.accept =
    kind === "pdf"
      ? "application/pdf,.pdf"
      : "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
  picker.addEventListener("change", async () => {
    const file = picker.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append("file", file);
    try {
      saveStatus.textContent = "Uploading…";
      const result = await api("/api/uploads", {
        method: "POST",
        body: formData,
      });
      value.value = result.url;
      setAtPath(siteContent, path, result.url);
      filePreview.updatePreview?.();
      const fileName = filePreview.querySelector(".upload-preview-name");
      if (fileName && kind === "pdf") fileName.textContent = result.filename;
      markUnsaved();
      saveStatus.textContent = "Upload ready · Save to publish";
    } catch (error) {
      saveStatus.textContent = "Upload failed";
      showEditorError(error.message);
    } finally {
      picker.value = "";
    }
  });
  fileLabel.append(picker);
  wrapper.append(fileLabel);
  container.append(wrapper);
  return value;
};

const defaultItem = (type) =>
  ({
    service: { title: "", description: "" },
    project: {
      category: "",
      title: "",
      description: "",
      image: "",
      alt: "",
      contribution: "",
      outcome: "",
      technologies: [],
      linkLabel: "View project",
      link: "",
      sourceUrl: "",
    },
    photo: { category: "", title: "", image: "", alt: "" },
    social: { label: "", url: "" },
    education: { institution: "", qualification: "", period: "", detail: "" },
    experience: { organization: "", role: "", period: "", detail: "" },
  })[type];

const listEditor = (title, description, path, type, fields) => {
  const section = card(title, description);
  const list = element("div", "item-list");
  const renderItems = () => {
    list.replaceChildren();
    const items = valueAtPath(siteContent, path);
    items.forEach((item, index) => {
      const itemCard = element("div", "item-editor");
      const itemHeader = element("div", "item-editor-head");
      itemHeader.append(
        element(
          "span",
          "",
          `${title.replace(/s$/, "")} ${String(index + 1).padStart(2, "0")}`,
        ),
      );
      const actions = element("div", "item-actions");
      for (const [label, offset] of [
        ["Move up", -1],
        ["Move down", 1],
      ]) {
        const move = element(
          "button",
          "move-item-button",
          label === "Move up" ? "↑" : "↓",
        );
        move.type = "button";
        move.setAttribute("aria-label", `${label} ${type} ${index + 1}`);
        move.disabled = index + offset < 0 || index + offset >= items.length;
        move.addEventListener("click", () => {
          [items[index], items[index + offset]] = [
            items[index + offset],
            items[index],
          ];
          markUnsaved();
          renderPage(currentPage);
        });
        actions.append(move);
      }
      const remove = element("button", "remove-item-button", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => {
        items.splice(index, 1);
        markUnsaved();
        renderPage(currentPage);
      });
      actions.append(remove);
      itemHeader.append(actions);
      itemCard.append(itemHeader);
      const grid = element("div", "editor-grid");
      fields.forEach((field) => {
        const fieldPath = `${path}.${index}${field.key ? `.${field.key}` : ""}`;
        if (field.upload) {
          uploadField(grid, fieldPath, field.label, field.upload);
          return;
        }
        const fieldOptions = {
          wide: field.wide,
          multiline: field.multiline,
          rows: field.rows,
          type: field.type,
          hint: field.hint,
        };
        if (field.list) {
          fieldOptions.value = (valueAtPath(siteContent, fieldPath) ?? []).join(
            "\n",
          );
          fieldOptions.onInput = (value) =>
            setAtPath(
              siteContent,
              fieldPath,
              value
                .split("\n")
                .map((entry) => entry.trim())
                .filter(Boolean),
            );
        }
        textField(grid, fieldPath, field.label, fieldOptions);
      });
      itemCard.append(grid);
      list.append(itemCard);
    });
  };
  renderItems();
  const addButton = element(
    "button",
    "add-item-button",
    `+ Add ${type === "photo" ? "photo" : type}`,
  );
  addButton.type = "button";
  addButton.addEventListener("click", () => {
    valueAtPath(siteContent, path).push(defaultItem(type));
    markUnsaved();
    renderPage(currentPage);
  });
  section.append(list, addButton);
  editorMain.append(section);
};

const showEditorError = (message) => {
  const existing = editorMain.querySelector(".editor-error");
  if (existing) existing.remove();
  const notice = element("p", "admin-alert editor-error", message);
  notice.setAttribute("role", "alert");
  editorMain.prepend(notice);
};

const textListEditor = (title, description, path, itemLabel, rows = 3) => {
  const section = card(title, description);
  const list = element("div", "item-list");
  const renderItems = () => {
    list.replaceChildren();
    const items = valueAtPath(siteContent, path);
    items.forEach((value, index) => {
      const itemCard = element("div", "item-editor");
      const itemHeader = element("div", "item-editor-head");
      itemHeader.append(
        element(
          "span",
          "",
          `${itemLabel} ${String(index + 1).padStart(2, "0")}`,
        ),
      );
      const actions = element("div", "item-actions");
      for (const [label, offset] of [
        ["Move up", -1],
        ["Move down", 1],
      ]) {
        const move = element(
          "button",
          "move-item-button",
          label === "Move up" ? "↑" : "↓",
        );
        move.type = "button";
        move.setAttribute(
          "aria-label",
          `${label} ${itemLabel.toLowerCase()} ${index + 1}`,
        );
        move.disabled = index + offset < 0 || index + offset >= items.length;
        move.addEventListener("click", () => {
          [items[index], items[index + offset]] = [
            items[index + offset],
            items[index],
          ];
          markUnsaved();
          renderPage(currentPage);
        });
        actions.append(move);
      }
      const remove = element("button", "remove-item-button", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => {
        items.splice(index, 1);
        markUnsaved();
        renderPage(currentPage);
      });
      actions.append(remove);
      itemHeader.append(actions);
      const input = element("textarea");
      input.rows = rows;
      input.value = value;
      input.setAttribute("aria-label", `${itemLabel} ${index + 1}`);
      input.addEventListener("input", () => {
        items[index] = input.value;
        markUnsaved();
      });
      itemCard.append(itemHeader, input);
      list.append(itemCard);
    });
  };
  renderItems();
  const addButton = element(
    "button",
    "add-item-button",
    `+ Add ${itemLabel.toLowerCase()}`,
  );
  addButton.type = "button";
  addButton.addEventListener("click", () => {
    valueAtPath(siteContent, path).push("");
    markUnsaved();
    renderPage(currentPage);
  });
  section.append(list, addButton);
  editorMain.append(section);
};

const renderOverview = () => {
  const counts = [
    ["Projects", siteContent.projects.items.length],
    ["Gallery photos", siteContent.gallery.items.length],
    ["Services", siteContent.services.items.length],
  ];
  const grid = element("div", "overview-grid");
  counts.forEach(([label, count]) => {
    const item = element("section", "overview-card");
    item.append(
      element("small", "", label),
      element("strong", "", String(count)),
    );
    grid.append(item);
  });
  editorMain.append(grid);

  const analyticsCard = card(
    "Portfolio traffic",
    "Daily aggregate page views and link clicks only. No visitor identifiers are saved; page views are not unique people.",
  );
  const analyticsStatus = element(
    "p",
    "analytics-status",
    "Loading traffic data…",
  );
  const analyticsMetrics = element("div", "analytics-grid");
  const analyticsChart = element("div", "analytics-chart");
  analyticsChart.setAttribute("role", "list");
  analyticsChart.setAttribute(
    "aria-label",
    "Daily page views over the last 30 days",
  );
  const rangeLabels = element("div", "analytics-range-labels");
  analyticsCard.append(
    analyticsStatus,
    analyticsMetrics,
    analyticsChart,
    rangeLabels,
  );
  editorMain.append(analyticsCard);

  api("/api/admin/analytics")
    .then((data) => {
      const metrics = [
        ["Page views today", data.today.pageViews],
        ["Page views · 7 days", data.last7Days.pageViews],
        ["Page views · 30 days", data.last30Days.pageViews],
        ["CV clicks · 30 days", data.last30Days.cvDownloads],
        ["Project clicks · 30 days", data.last30Days.projectClicks],
      ];
      analyticsMetrics.replaceChildren(
        ...metrics.map(([label, count]) => {
          const metric = element("div", "analytics-metric");
          metric.append(
            element("small", "", label),
            element("strong", "", String(count)),
          );
          return metric;
        }),
      );

      const maxPageViews = Math.max(
        1,
        ...data.daily.map((day) => day.pageViews),
      );
      analyticsChart.replaceChildren(
        ...data.daily.map((day) => {
          const bar = element(
            "span",
            `analytics-bar is-level-${
              day.pageViews === 0
                ? 0
                : Math.min(5, Math.ceil((day.pageViews / maxPageViews) * 5))
            }`,
          );
          const label = `${day.date}: ${day.pageViews} page views`;
          bar.title = label;
          bar.setAttribute("role", "listitem");
          bar.setAttribute("aria-label", label);
          return bar;
        }),
      );
      rangeLabels.replaceChildren(
        element("span", "", data.daily[0]?.date ?? ""),
        element("span", "", data.daily.at(-1)?.date ?? ""),
      );
      analyticsStatus.textContent = data.last30Days.pageViews
        ? "Daily page views · last 30 days"
        : "No public page views recorded yet. Counting starts with the next visit.";
    })
    .catch((error) => {
      analyticsStatus.classList.add("is-error");
      analyticsStatus.textContent = `Traffic data could not be loaded: ${error.message}`;
    });

  const feedbackCard = card(
    "Visitor feedback",
    "Anonymous ratings and optional notes submitted from the portfolio. Names, email addresses, and visitor identifiers are not collected.",
  );
  const feedbackStatus = element(
    "p",
    "analytics-status",
    "Loading visitor feedback…",
  );
  const feedbackSummary = element("p", "feedback-summary");
  const feedbackList = element("div", "visitor-feedback-list");
  feedbackCard.append(feedbackStatus, feedbackSummary, feedbackList);
  editorMain.append(feedbackCard);

  api("/api/admin/feedback")
    .then((data) => {
      feedbackSummary.textContent = data.count
        ? `${data.count} ${data.count === 1 ? "response" : "responses"} · Average rating ${data.averageRating} / 5`
        : "No feedback has been submitted yet.";
      if (!data.submissions.length) {
        feedbackStatus.textContent =
          "Feedback will appear here after a visitor submits a rating.";
        return;
      }
      feedbackStatus.textContent = `Most recent ${data.submissions.length} ${data.submissions.length === 1 ? "response" : "responses"}`;
      feedbackList.replaceChildren(
        ...data.submissions.map((submission) => {
          const item = element("article", "visitor-feedback-entry");
          const header = element("div", "visitor-feedback-entry-header");
          const rating = element(
            "strong",
            "",
            `${"★".repeat(submission.rating)}${"☆".repeat(5 - submission.rating)}`,
          );
          rating.setAttribute(
            "aria-label",
            `${submission.rating} out of 5 stars`,
          );
          const submittedAt = new Date(submission.submittedAt);
          const date = element("time", "", submittedAt.toLocaleString());
          date.dateTime = submittedAt.toISOString();
          header.append(rating, date);
          item.append(
            header,
            element("p", "", submission.comment || "No written note."),
          );
          feedbackList.append(item);
          return item;
        }),
      );
    })
    .catch((error) => {
      feedbackStatus.classList.add("is-error");
      feedbackStatus.textContent = `Visitor feedback could not be loaded: ${error.message}`;
    });

  const tip = element("div", "content-tip");
  tip.append(
    element("strong", "", "Your content, your way"),
    element(
      "span",
      "",
      "Choose a section from the menu to edit it. Save your changes when you’re ready, then preview the live page. Traffic counts are page views, not unique people.",
    ),
  );
  editorMain.append(tip);
};

const renderSite = () => {
  cardGrid(
    "Page identity",
    "This title appears in the browser tab and search previews.",
    (grid) => {
      textField(grid, "site.title", "Page title");
      textField(grid, "site.description", "Search description", {
        multiline: true,
        rows: 3,
        wide: true,
      });
      textField(grid, "site.brand", "Navigation brand");
      textField(grid, "site.footerBrand", "Footer brand");
      textField(grid, "site.footerInitials", "Footer initials");
    },
  );
  cardGrid("Navigation", "Update the labels in the main menu.", (grid) => {
    for (const [key, label] of Object.entries({
      about: "About",
      work: "Work",
      gallery: "Gallery",
      tools: "Tools",
      contact: "Contact",
      admin: "Admin login",
    }))
      textField(grid, `navigation.${key}`, label);
  });
};

const renderHome = () => {
  cardGrid(
    "Home introduction",
    "The opening message visitors see first.",
    (grid) => {
      textField(grid, "hero.eyebrow", "Intro line");
      textField(grid, "hero.title", "Main heading", {
        multiline: true,
        rows: 2,
        wide: true,
      });
      textField(grid, "hero.intro", "Short introduction", {
        multiline: true,
        rows: 4,
        wide: true,
      });
      textField(grid, "hero.cta", "Button label");
    },
  );
  const images = card(
    "Portrait & CV",
    "Upload a replacement or paste a file path.",
  );
  const imageGrid = element("div", "editor-grid");
  uploadField(imageGrid, "hero.portraitSrc", "Portrait");
  textField(imageGrid, "hero.portraitAlt", "Portrait description");
  textField(imageGrid, "hero.cvLabel", "CV button label");
  uploadField(imageGrid, "hero.cvUrl", "CV PDF", "pdf");
  images.append(imageGrid);
  editorMain.append(images);
  cardGrid(
    "About section",
    "Share a little more about what you do.",
    (grid) => {
      textField(grid, "about.label", "Section label");
      textField(grid, "about.title", "Heading", { wide: true });
    },
  );
  textListEditor(
    "About paragraphs",
    "Add one paragraph per card, then change their order or remove one.",
    "about.paragraphs",
    "Paragraph",
    4,
  );
  cardGrid(
    "Profile bar",
    "Optional details shown when visitors open Profile in the top navigation.",
    (grid) => {
      textField(grid, "profile.intro", "Profile introduction", {
        multiline: true,
        rows: 3,
        wide: true,
      });
    },
  );
  listEditor(
    "Education",
    "Optional. Add only education details you want to share publicly.",
    "profile.education",
    "education",
    [
      { key: "qualification", label: "Qualification or program" },
      { key: "institution", label: "School or institution" },
      { key: "period", label: "Dates or period" },
      {
        key: "detail",
        label: "Additional detail",
        multiline: true,
        rows: 3,
        wide: true,
      },
    ],
  );
  listEditor(
    "Work experience",
    "Optional. Include an employer and role only if you want them shown.",
    "profile.experience",
    "experience",
    [
      { key: "role", label: "Role" },
      { key: "organization", label: "Employer or organization" },
      { key: "period", label: "Dates or period" },
      {
        key: "detail",
        label: "Responsibilities or achievement",
        multiline: true,
        rows: 3,
        wide: true,
      },
    ],
  );
};

const renderServices = () => {
  cardGrid("Section heading", "", (grid) =>
    textField(grid, "services.label", "Section label"),
  );
  listEditor(
    "Services",
    "Each item becomes a small feature in this section.",
    "services.items",
    "service",
    [
      { key: "title", label: "Service name" },
      {
        key: "description",
        label: "Description",
        multiline: true,
        rows: 3,
        wide: true,
      },
    ],
  );
};

const renderProjects = () => {
  cardGrid("Section introduction", "", (grid) => {
    textField(grid, "projects.label", "Section label");
    textField(grid, "projects.title", "Heading");
    textField(grid, "projects.intro", "Description", {
      multiline: true,
      rows: 3,
      wide: true,
    });
  });
  listEditor(
    "Projects",
    "The first project is displayed as the featured project.",
    "projects.items",
    "project",
    [
      { key: "title", label: "Project name" },
      { key: "category", label: "Project type" },
      {
        key: "description",
        label: "Description",
        multiline: true,
        rows: 3,
        wide: true,
      },
      { key: "image", label: "Preview image", upload: "image" },
      { key: "alt", label: "Image description", wide: true },
      {
        key: "contribution",
        label: "My contribution",
        multiline: true,
        rows: 3,
        wide: true,
        hint: "Optional. Describe what you personally built or decided.",
      },
      {
        key: "outcome",
        label: "Outcome",
        multiline: true,
        rows: 3,
        wide: true,
        hint: "Optional. Use a real result or lesson; do not guess metrics.",
      },
      {
        key: "technologies",
        label: "Technologies",
        list: true,
        multiline: true,
        rows: 3,
        wide: true,
        hint: "Put one technology on each line.",
      },
      { key: "linkLabel", label: "Project button label" },
      {
        key: "link",
        label: "Live project URL",
        hint: "Use a full HTTPS URL; leave empty to hide the button.",
      },
      {
        key: "sourceUrl",
        label: "Source code URL",
        hint: "Optional HTTPS repository link; leave empty if the code is private.",
      },
    ],
  );
};

const renderGallery = () => {
  cardGrid("Section introduction", "", (grid) => {
    textField(grid, "gallery.label", "Section label");
    textField(grid, "gallery.title", "Heading");
    textField(grid, "gallery.intro", "Description", {
      multiline: true,
      rows: 3,
      wide: true,
    });
  });
  listEditor(
    "Photos",
    "Add as many images as you need; the layout adjusts automatically.",
    "gallery.items",
    "photo",
    [
      { key: "image", label: "Photo", upload: "image" },
      { key: "alt", label: "Image description", wide: true },
      { key: "category", label: "Caption category" },
      { key: "title", label: "Caption title" },
    ],
  );
};

const renderContact = () => {
  cardGrid(
    "Contact section",
    "Set the copy and the address visitors can use to reach you.",
    (grid) => {
      textField(grid, "contact.label", "Section label");
      textField(grid, "contact.title", "Heading");
      textField(grid, "contact.intro", "Description", {
        multiline: true,
        rows: 3,
        wide: true,
      });
      textField(grid, "contact.email", "Public email address", {
        type: "email",
        wide: true,
        hint: "When set, the contact form opens a prefilled email draft in the visitor’s email app.",
      });
      textField(grid, "contact.nameLabel", "Name field label");
      textField(grid, "contact.emailLabel", "Email field label");
      textField(grid, "contact.messageLabel", "Message field label");
      textField(grid, "contact.submitLabel", "Form button label");
      textField(grid, "contact.formNote", "Form note", {
        multiline: true,
        rows: 2,
        wide: true,
        hint: "Displayed when no public email is configured.",
      });
    },
  );
  listEditor(
    "Social links",
    "Leave a URL blank to keep that link hidden.",
    "contact.socialLinks",
    "social",
    [
      { key: "label", label: "Link label" },
      { key: "url", label: "Link URL" },
    ],
  );
  cardGrid("Footer", "", (grid) => {
    textField(grid, "footer.cvLabel", "CV link label");
    textField(grid, "footer.backToTop", "Back-to-top link");
  });
};

const renderSkills = () => {
  textListEditor(
    "Skills strip",
    "Manage the items in the moving strip between projects and gallery.",
    "marquee.items",
    "Skill",
    2,
  );
  cardGrid(
    "Tools section",
    "The technologies listed in the tools section.",
    (grid) => {
      textField(grid, "tools.label", "Section label");
      textField(grid, "tools.title", "Heading", { wide: true });
    },
  );
  textListEditor(
    "Tools",
    "Add, remove, and reorder the technologies shown in the tools section.",
    "tools.items",
    "Tool",
    2,
  );
};

const renderVisibility = () => {
  const section = card(
    "Visible sections",
    "Hidden sections are removed from the public page and their navigation links.",
  );
  const list = element("div", "visibility-list");
  const sections = [
    [
      "hero",
      "Home introduction",
      "Your headline, short introduction, portrait, and CV link.",
    ],
    ["about", "About", "Your personal introduction and background."],
    ["services", "Services", "The services and skills you offer."],
    ["projects", "Projects", "Your featured work and project links."],
    ["marquee", "Skills strip", "The animated technology strip."],
    ["gallery", "Gallery", "Your personal and work photos."],
    ["tools", "Tools", "The tools and technologies you use."],
    ["contact", "Contact", "Your contact details, form, and social links."],
  ];
  sections.forEach(([key, title, description]) => {
    toggleField(list, `visibility.${key}`, title, description);
  });
  section.append(list);
  editorMain.append(section);
};

const renderAccount = () => {
  const section = card(
    "Change password",
    "Use a unique password with at least 12 characters.",
  );
  const form = element("form", "account-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const result = await api("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: form.elements.currentPassword.value,
          newPassword: form.elements.newPassword.value,
        }),
      });
      setCsrfToken(result.csrfToken);
      form.reset();
      saveStatus.textContent = "Password updated";
    } catch (error) {
      showEditorError(error.message);
    } finally {
      button.disabled = false;
    }
  });
  const current = element("label", "editor-field");
  current.append(element("span", "field-label", "Current password"));
  const currentInput = element("input");
  currentInput.type = "password";
  currentInput.name = "currentPassword";
  currentInput.autocomplete = "current-password";
  currentInput.required = true;
  current.append(currentInput);
  const next = element("label", "editor-field");
  next.append(element("span", "field-label", "New password"));
  const nextInput = element("input");
  nextInput.type = "password";
  nextInput.name = "newPassword";
  nextInput.autocomplete = "new-password";
  nextInput.minLength = 12;
  nextInput.required = true;
  next.append(nextInput);
  const submit = element("button", "admin-primary-button", "Update password");
  submit.type = "submit";
  form.append(current, next, submit);
  section.append(form);
  editorMain.append(section);
};

function renderPage(page) {
  currentPage = page;
  editorMain.replaceChildren(heading(page));
  document.querySelector("#breadcrumb-current").textContent =
    pageDetails[page][0];
  document.querySelectorAll(".admin-nav-item").forEach((item) => {
    const active = item.dataset.page === page;
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  if (page === "overview") renderOverview();
  if (page === "site") renderSite();
  if (page === "home") renderHome();
  if (page === "services") renderServices();
  if (page === "projects") renderProjects();
  if (page === "gallery") renderGallery();
  if (page === "skills") renderSkills();
  if (page === "contact") renderContact();
  if (page === "visibility") renderVisibility();
  if (page === "account") renderAccount();
  editorMain.focus({ preventScroll: true });
  saveButton.hidden = !hasUnsavedChanges || page === "account";
}

const openDashboard = async (username) => {
  const result = await api("/api/content");
  siteContent = result.content;
  document.querySelector("#admin-username").textContent = username;
  authScreen.hidden = true;
  adminApp.hidden = false;
  renderPage("overview");
};

document.querySelectorAll(".admin-nav-item").forEach((button) => {
  button.addEventListener("click", () => renderPage(button.dataset.page));
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authAlert.hidden = true;
  const submit = loginForm.querySelector("button");
  submit.disabled = true;
  try {
    const result = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: loginForm.elements.username.value,
        password: loginForm.elements.password.value,
      }),
    });
    setCsrfToken(result.csrfToken);
    loginForm.reset();
    await openDashboard(result.username);
  } catch (error) {
    showAuthError(error.message);
  } finally {
    submit.disabled = false;
  }
});

setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authAlert.hidden = true;
  const submit = setupForm.querySelector("button");
  submit.disabled = true;
  try {
    const result = await api("/api/setup", {
      method: "POST",
      body: JSON.stringify({
        setupToken: setupForm.elements.setupToken.value,
        username: setupForm.elements.username.value,
        password: setupForm.elements.password.value,
      }),
    });
    setCsrfToken(result.csrfToken);
    setupForm.reset();
    await openDashboard(result.username);
  } catch (error) {
    showAuthError(error.message);
  } finally {
    submit.disabled = false;
  }
});

saveButton.addEventListener("click", async () => {
  saveButton.disabled = true;
  saveStatus.textContent = "Saving…";
  try {
    const result = await api("/api/content", {
      method: "PUT",
      body: JSON.stringify({ content: siteContent }),
    });
    siteContent = result.content;
    clearUnsaved();
    saveStatus.textContent = "Saved just now";
  } catch (error) {
    saveStatus.textContent = "Save failed";
    showEditorError(error.message);
  } finally {
    saveButton.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
    window.location.reload();
  } catch (error) {
    showEditorError(error.message);
  }
});

const initialize = async () => {
  try {
    const csrf = await api("/api/auth/csrf");
    setCsrfToken(csrf.csrfToken);
    const status = await api("/api/auth/status");
    if (status.authenticated) {
      await openDashboard(status.username);
      return;
    }
    if (status.setupRequired) {
      document.querySelector("#auth-title").textContent = "Make it yours.";
      document.querySelector("#auth-description").textContent =
        status.setupConfigured
          ? "Create the private admin account for your portfolio."
          : "Add CMS_SETUP_TOKEN to your server settings before creating the admin account.";
      setupForm.hidden = !status.setupConfigured;
      if (!status.setupConfigured)
        showAuthError("The CMS is waiting for its one-time setup token.");
      return;
    }
    loginForm.hidden = false;
  } catch (error) {
    showAuthError(`Could not connect to the CMS. ${error.message}`);
  }
};

initialize();
