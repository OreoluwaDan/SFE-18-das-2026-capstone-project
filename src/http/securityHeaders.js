// Headers added to every response, pages and API alike.
//
// Content-Security-Policy: the browser only runs scripts, styles and fonts that come from
// this same site. The pages have no inline scripts or styles, so nothing is allowed
// inline, and if someone ever got text onto a page, it could not run as a script.
// img-src allows data: because the ticket picture is made in the page.
export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  // The browser must trust the content type we send and never guess another one.
  'x-content-type-options': 'nosniff',
  // Links to other sites do not carry this site's address.
  'referrer-policy': 'no-referrer',
  // Nobody can put the site inside a frame on another page.
  'x-frame-options': 'DENY',
  // Only this site may use the camera (for scanning tickets). Nothing else is needed.
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
};

export function applySecurityHeaders(response) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
}