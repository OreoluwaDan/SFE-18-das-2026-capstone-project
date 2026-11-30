// Settings that come from environment variables.
export function parsePort(value) {
  if (value === undefined || value === '') return 3000;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) {
    throw new RangeError('PORT must be a whole number from 0 to 65535');
  }
  return port;
}

export const PORT = parsePort(process.env.PORT);