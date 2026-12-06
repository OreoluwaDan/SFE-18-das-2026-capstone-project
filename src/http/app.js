// The web server. It only translates between HTTP and the rest of the app.
// No business rules belong here.
import { readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { applySecurityHeaders } from './securityHeaders.js';
import { Router } from './router.js';

const PUBLIC_DIRECTORY = fileURLToPath(new URL('../../public/', import.meta.url));

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

// Any other DomainError code becomes 400.
const STATUS_BY_CODE = {
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SOLD_OUT: 409,
  EMAIL_TAKEN: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  EVENT_STARTED: 409,
  BOOKING_EXPIRED: 409,
  NOT_SOLD_OUT: 409,
  ALREADY_ON_WAITLIST: 409,
  OFFER_EXPIRED: 409,
  WRONG_EVENT: 409,
  ALREADY_CHECKED_IN: 409,
  TICKET_CANCELLED: 409,
  TICKET_NOT_PAID: 409,
  RATE_LIMITED: 429,
};

// File system errors that simply mean "there is no such file".
const MISSING_FILE_CODES = ['ENOENT', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG'];

function sendJson(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(text);
}

// `details` carries extra facts, such as when a ticket was first used. A rate limit
// also sets the Retry-After header, the number of seconds to wait.
function sendError(response, status, code, message, details) {
  if (details?.retryAfterSeconds) response.setHeader('retry-after', String(details.retryAfterSeconds));
  sendJson(response, status, { error: { code, message, ...(details === undefined ? {} : { details }) } });
}

async function readJsonBody(request) {
  request.setEncoding('utf8');
  let text = '';
  for await (const chunk of request) text += chunk;
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError('INVALID_JSON', 'The request body is not valid JSON');
  }
}

async function serveFile(response, pathname, publicDirectory) {
  const notFound = () => new DomainError('NOT_FOUND', 'File not found');
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new DomainError('VALIDATION', 'The path is not valid');
  }
  if (decoded.includes('\0')) throw notFound();

  let content;
  let file;
  try {
    const root = await realpath(publicDirectory);
    // realpath follows ".." and links, so we check where the file REALLY is.
    file = await realpath(resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`));
    if (!file.startsWith(root + sep)) throw notFound();
    content = await readFile(file);
  } catch (error) {
    if (MISSING_FILE_CODES.includes(error.code)) throw notFound();
    throw error;
  }

  response.writeHead(200, {
    'content-type': CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': content.length,
  });
  response.end(content); // Node leaves out the body for HEAD requests
}

export function createApp({ router = new Router(), publicDirectory = PUBLIC_DIRECTORY } = {}) {
  router.add('GET', '/health', () => ({ status: 200, body: { status: 'ok' } }));

  return createServer(async (request, response) => {
    applySecurityHeaders(response);
    try {
      if (!request.url.startsWith('/')) {
        throw new DomainError('VALIDATION', 'The path is not valid');
      }
      const { pathname, searchParams } = new URL(`http://localhost${request.url}`);
      const isApi = pathname === '/api' || pathname.startsWith('/api/');
      const body = isApi ? await readJsonBody(request) : undefined;
      const route = router.match(request.method, pathname);

      if (route) {
        const query = Object.fromEntries(searchParams);
        const { headers } = request;
        // The address of the connection. It is never taken from a header the client can set.
        const ip = request.socket.remoteAddress ?? 'unknown';
        const result = await route.handler({ params: route.params, query, body, headers, ip });
        sendJson(response, result.status, result.body);
      } else if (!isApi && (request.method === 'GET' || request.method === 'HEAD')) {
        await serveFile(response, pathname, publicDirectory);
      } else {
        throw new DomainError('NOT_FOUND', 'Route not found');
      }
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
      } else if (error instanceof DomainError) {
        sendError(response, STATUS_BY_CODE[error.code] ?? 400, error.code, error.message, error.details);
      } else {
        // Details stay in the server's terminal. The client never sees them.
        console.error(error);
        sendError(response, 500, 'INTERNAL_ERROR', 'Something went wrong');
      }
    }
  });
}