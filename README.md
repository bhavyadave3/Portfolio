# Personal Developer Portfolio

A responsive portfolio built with semantic HTML, CSS, and vanilla JavaScript.

## Run locally

Requires Node.js 20 or newer. Run:

```sh
npm start
```

Then open `http://localhost:3000`. To run the backend tests, use `npm test`.

## Enable contact email

The form posts to the same-origin `/api/contact` endpoint. The Node server sends submissions through Resend; the API key is only read by the server and is never exposed to browser code.

1. Create a Resend account and verify the destination address `bhavyadave37@gmail.com`.
2. Create a Resend API key.
3. For production sending, verify a domain in Resend and set `EMAIL_FROM` to a sender address on that domain. Resend's `onboarding@resend.dev` sender is provided for initial testing and is restricted by Resend.
4. In Render, create a new Blueprint from this repository and use the included `render.yaml`. Set `RESEND_API_KEY` in the service's environment settings. `CONTACT_EMAIL` is prefilled with the address above; set `EMAIL_FROM` to your verified sender.
5. After deployment, open the Render service URL and submit a test message. The `/api/health` route is used for Render health checks.

GitHub Pages serves static files only and cannot run this backend. Deploy the site and API together on Render so the contact form can use the same-origin endpoint. Keep provider keys in Render environment variables; never commit them.

## Personalize before publishing

- Update the introduction and availability note in `index.html` when they change.
- Add a real portrait at `assets/images/profile-placeholder.svg` (or update the image source and alt text).
- Add GitHub repository and live demo URLs to project cards only when they are verified; the resume does not provide project-specific URLs.
- Keep the listed skills, education, certifications, and eight resume projects current.
- The resume download links to `assets/Bhavya-Resume.pdf`; replace it when you update your resume.
- Contact messages are validated by the Node API and sent to the configured email address through Resend.

## Features

- Responsive navigation with keyboard-operable mobile menu
- Smooth anchor navigation and active-section indicator
- Lightweight typing and scroll-reveal effects, with reduced-motion support
- Accessible labels, focus styles, and form validation
- Same-origin contact API, server-side validation, honeypot, rate limiting, and Resend delivery
- CSS-generated project artwork and a local SVG profile placeholder

