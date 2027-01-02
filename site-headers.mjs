// Supplement the editor's document CSP. Framing restrictions require an
// HTTP header and the connection restriction also covers worker responses.
export const siteHeaders={
  'Content-Security-Policy':"frame-ancestors 'none'; frame-src 'none'; connect-src 'self'",
  'X-Frame-Options':'DENY',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), geolocation=(), microphone=(self)'
}
