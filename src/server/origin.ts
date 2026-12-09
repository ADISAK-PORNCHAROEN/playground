export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (origin === null && referer === null) return false;

  const configured = process.env.AUTH_URL;
  try {
    const trusted = new URL(configured ?? request.url);
    const source = new URL(origin ?? referer ?? "");
    if (!['http:', 'https:'].includes(trusted.protocol) || trusted.username || trusted.password) return false;
    if (!['http:', 'https:'].includes(source.protocol) || source.username || source.password) return false;
    if (origin !== null && origin !== source.origin) return false;
    return source.origin === trusted.origin;
  } catch {
    return false;
  }
}
