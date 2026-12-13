const contentPath = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);

const makeElement = (tagName, className, text) => {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

const makeLink = (url, label, className = "") => {
  const link = makeElement("a", className, label);
  link.href = url;
  if (/^https:\/\//i.test(url)) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  return link;
};

const renderProjects = (projects) => {
  const container = document.querySelector("[data-projects]");
  container.replaceChildren(...projects.items.map((project, index) => {
    const article = makeElement("article", `project${index === 0 ? " project--featured" : ""}`);
    const imageFrame = makeElement("div", "project-image portfolio-image");
    const image = makeElement("img");
    image.src = project.image;
    image.alt = project.alt;
    imageFrame.append(image);
    article.append(imageFrame);
    article.append(makeElement("p", "project-kind", project.category));
    article.append(makeElement("h3", "", project.title));
    article.append(makeElement("p", "", project.description));

    const technologies = makeElement("ul", "project-tools");
    technologies.setAttribute("aria-label", "Built with");
    technologies.append(...project.technologies.map((technology) => makeElement("li", "", technology)));
    article.append(technologies);

    if (project.link) {
      const links = makeElement("div", "project-links");
      const link = makeLink(project.link, `${project.linkLabel} `, "button project-button");
      link.append(makeElement("span", "", "↗"));
      link.lastElementChild.setAttribute("aria-hidden", "true");
      links.append(link);
      article.append(links);
    }
    return article;
  }));
};

const renderGallery = (gallery) => {
  const container = document.querySelector("[data-gallery]");
  container.replaceChildren(...gallery.items.map((photo) => {
    const figure = makeElement("figure", "gallery-item");
    const image = makeElement("img");
    image.src = photo.image;
    image.alt = photo.alt;
    figure.append(image);
    const caption = makeElement("figcaption");
    caption.append(makeElement("span", "", photo.category), makeElement("strong", "", photo.title));
    figure.append(caption);
    return figure;
  }));
};

const renderServices = (services) => {
  const container = document.querySelector("[data-services]");
  container.replaceChildren(...services.items.map((service) => {
    const article = makeElement("article");
    article.append(makeElement("h3", "", service.title), makeElement("p", "", service.description));
    return article;
  }));
};

const renderMarquee = (items) => {
  const track = document.querySelector("[data-marquee-track]");
  track.replaceChildren(...[0, 1].map(() => {
    const group = makeElement("div", "marquee-group");
    group.append(...items.flatMap((item) => {
      const text = makeElement("span", "", item);
      const separator = makeElement("i", "", "✳");
      separator.setAttribute("aria-hidden", "true");
      return [text, separator];
    }));
    return group;
  }));
};

const renderContent = (content) => {
  document.title = content.site.title;
  document.querySelector("[data-site-description]").content = content.site.description;
  document.querySelector("[data-site-brand]").textContent = content.site.brand;
  document.querySelector("[data-site-footer-brand]").textContent = content.site.footerBrand;
  document.querySelector("[data-site-footer-initials]").textContent = content.site.footerInitials;

  document.querySelectorAll("[data-content]").forEach((element) => {
    const value = contentPath(content, element.dataset.content);
    if (typeof value === "string") element.textContent = value;
  });
  document.querySelectorAll("[data-nav]").forEach((element) => {
    element.textContent = content.navigation[element.dataset.nav];
  });
  document.querySelectorAll("[data-public-section]").forEach((section) => {
    section.hidden = !content.visibility[section.dataset.publicSection];
  });
  document.querySelectorAll("[data-section-link]").forEach((link) => {
    link.hidden = !content.visibility[link.dataset.sectionLink];
  });
  document.querySelector("[data-hero-cta]").hidden = !content.visibility.projects;

  const portrait = document.querySelector("[data-hero-image]");
  portrait.src = content.hero.portraitSrc;
  portrait.alt = content.hero.portraitAlt;
  const heroCv = document.querySelector("[data-hero-cv]");
  heroCv.href = content.hero.cvUrl;
  heroCv.download = content.hero.cvUrl.split("/").pop() || "Samba-Noel-CV.pdf";
  const footerCv = document.querySelector("[data-footer-cv]");
  footerCv.href = content.hero.cvUrl;
  footerCv.download = heroCv.download;

  const aboutParagraphs = document.querySelector("[data-about-paragraphs]");
  aboutParagraphs.replaceChildren(...content.about.paragraphs.map((text) => makeElement("p", "", text)));
  renderServices(content.services);
  renderProjects(content.projects);
  renderGallery(content.gallery);
  renderMarquee(content.marquee.items);
  document.querySelector("[data-marquee]").setAttribute(
    "aria-label",
    `Web development tools and focus areas: ${content.marquee.items.join(", ")}`
  );
  document.querySelector("[data-tools]").textContent = content.tools.items.join(" · ");

  const emailContact = document.querySelector("[data-contact-email]");
  emailContact.replaceChildren();
  emailContact.hidden = !content.contact.email;
  if (content.contact.email) {
    emailContact.append(makeLink(`mailto:${content.contact.email}`, content.contact.email));
  }

  const socials = document.querySelector("[data-socials]");
  socials.replaceChildren(...content.contact.socialLinks
    .filter((social) => social.label && social.url)
    .map((social) => makeLink(social.url, social.label)));
  socials.hidden = socials.childElementCount === 0;
  document.querySelector(".form-note").dataset.successMessage = content.contact.formNote;
  document.querySelector("#year").textContent = new Date().getFullYear();
};

if (window.location.protocol !== "file:") {
  fetch("/api/content", { headers: { Accept: "application/json" } })
    .then((response) => {
      if (!response.ok) throw new Error(`Content request returned ${response.status}`);
      return response.json();
    })
    .then(({ content }) => renderContent(content))
    .catch((error) => {
      console.error("Could not load the latest portfolio content.", error);
      const notice = document.createElement("p");
      notice.className = "site-content-error";
      notice.setAttribute("role", "status");
      notice.textContent = "The latest portfolio updates are temporarily unavailable.";
      document.querySelector("main").prepend(notice);
    });
}
