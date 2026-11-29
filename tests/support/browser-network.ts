import { expect, type Page, type Request } from "@playwright/test";

export function watchSameOriginRequests(page: Page): () => void {
  const appOrigin = new URL(page.url()).origin;
  const externalOrigins = new Set<string>();
  const record = (request: Request) => {
    const origin = new URL(request.url()).origin;
    if (origin !== appOrigin) externalOrigins.add(origin);
  };
  page.on("request", record);
  return () => {
    page.off("request", record);
    expect([...externalOrigins]).toEqual([]);
  };
}
