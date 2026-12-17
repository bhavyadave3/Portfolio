"use strict";

const menuToggle = document.querySelector(".menu-toggle");
const navMenu = document.querySelector(".nav-menu");
const navLinks = document.querySelectorAll(".nav-link");
const typingText = document.querySelector(".typing-text");
const contactForm = document.querySelector("#contact-form");
const formStatus = document.querySelector("#form-status");

if (menuToggle && navMenu) {
  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Open navigation menu" : "Close navigation menu");
    navMenu.classList.toggle("is-open", !isOpen);
  });

  navLinks.forEach((link) => {
    link.addEventListener("click", () => {
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "Open navigation menu");
      navMenu.classList.remove("is-open");
    });
  });
}

const roles = ["Building for the web", "Learning by creating", "Growing one project at a time"];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (typingText && !reduceMotion) {
  let roleIndex = 0;
  let characterIndex = roles[0].length;
  let deleting = true;

  const typeNext = () => {
    const currentRole = roles[roleIndex];
    if (deleting) {
      characterIndex -= 1;
      typingText.textContent = currentRole.slice(0, characterIndex);
    } else {
      characterIndex += 1;
      typingText.textContent = currentRole.slice(0, characterIndex);
    }

    let delay = deleting ? 38 : 65;
    if (!deleting && characterIndex === currentRole.length) {
      deleting = true;
      delay = 1500;
    } else if (deleting && characterIndex === 0) {
      deleting = false;
      roleIndex = (roleIndex + 1) % roles.length;
      delay = 350;
    }

    window.setTimeout(typeNext, delay);
  };

  window.setTimeout(typeNext, 1800);
}

const revealElements = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window && !reduceMotion) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealElements.forEach((element) => revealObserver.observe(element));
} else {
  revealElements.forEach((element) => element.classList.add("is-visible"));
}

const sections = document.querySelectorAll("main section[id]");
if ("IntersectionObserver" in window) {
  const sectionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      navLinks.forEach((link) => {
        const isCurrent = link.getAttribute("href") === `#${entry.target.id}`;
        link.classList.toggle("active", isCurrent);
        if (isCurrent) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    });
  }, { rootMargin: "-30% 0px -60% 0px" });
  sections.forEach((section) => sectionObserver.observe(section));
}

const year = document.querySelector("#current-year");
if (year) year.textContent = String(new Date().getFullYear());

if (contactForm && formStatus) {
  contactForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!contactForm.reportValidity()) return;

    const submitButton = contactForm.querySelector('button[type="submit"]');
    const formData = new FormData(contactForm);
    const message = Object.fromEntries(formData.entries());

    submitButton.disabled = true;
    contactForm.setAttribute("aria-busy", "true");
    formStatus.classList.remove("is-success", "is-error");
    formStatus.textContent = "Sending your message...";

    fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
    })
      .then(async (response) => {
        const contentType = response.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
          if (response.status === 404) {
            throw new Error("The contact service is not deployed on this website yet.");
          }
          throw new Error("The contact service returned an invalid response.");
        }

        let result;
        try {
          result = await response.json();
        } catch {
          throw new Error("The contact service returned an invalid response.");
        }
        if (!response.ok) {
          throw new Error(result.error || "Your message could not be sent.");
        }
        formStatus.textContent = "Thanks! Your message has been sent. I’ll get back to you soon.";
        formStatus.classList.add("is-success");
        contactForm.reset();
      })
      .catch((error) => {
        const errorMessage = error instanceof TypeError
          ? "Couldn't connect to the contact service."
          : error.message;
        const fallbackSubject = encodeURIComponent(message.subject);
        const fallbackBody = encodeURIComponent(
          `Name: ${message.name}\nEmail: ${message.email}\n\n${message.message}`,
        );
        formStatus.replaceChildren(document.createTextNode(`${errorMessage} `));
        const emailLink = document.createElement("a");
        emailLink.href = `mailto:bhavyadave37@gmail.com?subject=${fallbackSubject}&body=${fallbackBody}`;
        emailLink.textContent = "Email me directly";
        formStatus.append(emailLink, document.createTextNode(" to send your message."));
        formStatus.classList.add("is-error");
      })
      .finally(() => {
        submitButton.disabled = false;
        contactForm.removeAttribute("aria-busy");
      });
  });
}
