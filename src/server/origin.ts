export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const configured = process.env.AUTH_URL;
  if (!configured) return origin === new URL(request.url).origin;
  try {
    const trusted = new URL(configured);
    if (!['http:', 'https:'].includes(trusted.protocol) || trusted.username || trusted.password) return false;
    return origin === trusted.origin;
  } catch {
    return false;
  }
}
