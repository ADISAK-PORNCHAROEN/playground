import { createServer } from "node:http";

const server = createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/api/v1/chat") { response.writeHead(404).end(); return; }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = new Request(`http://127.0.0.1${request.url}`, { method: "POST", headers: { "content-type": request.headers["content-type"] ?? "" }, body: Buffer.concat(chunks) });
  const form = await body.formData();
  const prompt = form.get("message");
  const file = form.get("file");
  if (typeof prompt !== "string") { response.writeHead(422).end(); return; }
  if (prompt.includes("simulate upstream failure")) { response.writeHead(429).end(); return; }
  const answer = prompt.includes("What test code") && prompt.includes("CLOUD-7426")
    ? "CLOUD-7426"
    : file instanceof File
      ? `OK — received ${file.name}`
      : "OK";
  response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ answer }));
});
server.listen(0, "127.0.0.1", () => process.send?.(server.address().port));
