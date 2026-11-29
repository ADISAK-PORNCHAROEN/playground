import { createServer } from "node:http";

const server = createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/api/v1/chat/completions") { response.writeHead(404).end(); return; }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const { messages } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const last = messages.at(-1).content;
  if (last === "simulate upstream failure") { response.writeHead(429).end(); return; }
  const answer = last.startsWith("What test code") && messages.some((entry) => entry.role === "user" && entry.content.includes("CLOUD-7426")) ? "CLOUD-7426" : "OK";
  response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ answer }));
});
server.listen(0, "127.0.0.1", () => process.send?.(server.address().port));
