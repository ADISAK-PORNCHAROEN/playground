import {
  authenticationFailureResponse,
  requireOwnerWhenEnforced,
} from "@/server/auth";
import { validateChatUpload } from "@/server/chat-upload-policy";

const services = {
  ocr: process.env.OCR_API_URL ?? "http://192.168.1.112:8001",
  stt: process.env.STT_API_URL ?? "http://192.168.1.112:8002",
  chat: process.env.CHAT_API_URL ?? "http://127.0.0.1:5000",
};

export async function POST(request: Request) {
  try {
    await requireOwnerWhenEnforced();
  } catch (error) {
    const response = authenticationFailureResponse(error);
    if (response) return response;
    throw error;
  }

  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 26 * 1024 * 1024) return Response.json({ error: "Request is too large." }, { status: 413 });
    const data = await request.formData();
    const service = data.get("service");
    const action = data.get("action");
    const id = data.get("id");
    const file = data.get("file");
    if (service !== "ocr" && service !== "stt" && service !== "chat") return Response.json({ error: "Invalid service" }, { status: 400 });
    if (service === "chat" && file !== null) {
      if (!(file instanceof File)) return Response.json({ error: "Invalid chat attachment." }, { status: 400 });
      const failure = await validateChatUpload(file);
      if (failure === "empty") return Response.json({ error: "The attached file is empty." }, { status: 400 });
      if (failure === "too-large") return Response.json({ error: "Chat attachments must be 20 MiB or smaller." }, { status: 413 });
      if (failure === "unsupported-type") return Response.json({ error: "Chat accepts PDF, PNG, and JPEG files only." }, { status: 415 });
    }
    if (file instanceof File && file.size > 25 * 1024 * 1024) return Response.json({ error: "File exceeds the demo limit of 25 MB." }, { status: 413 });
    if (service === "ocr" && file instanceof File && file.size > 20 * 1024 * 1024) return Response.json({ error: "OCR accepts files up to 20 MB." }, { status: 413 });
    const form = new FormData();
    let path = "";
    let method = "GET";
    if (action === "submit") {
      method = "POST";
      if (service === "chat") {
        const message = data.get("message");
        if (typeof message !== "string" || !message.trim() || message.length > 10000) return Response.json({ error: "Enter a message of up to 10,000 characters." }, { status: 400 });
        form.set("message", message);
        if (file instanceof File && file.size) form.set("file", file);
        path = "/api/v1/chat";
      } else {
        if (!(file instanceof File) || !file.size) return Response.json({ error: "Choose a file." }, { status: 400 });
        form.set("file", file);
        if (service === "stt") form.set("model", "turbo");
        path = service === "ocr" ? "/api/v1/ocr/jobs" : "/jobs";
      }
    } else if ((action === "status" || action === "result") && service !== "chat" && typeof id === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(id)) {
      path = service === "ocr" ? `/api/v1/ocr/jobs/${id}${action === "result" ? "/pages" : ""}` : `/jobs/${id}${action === "result" ? "/result?format=json" : ""}`;
    } else return Response.json({ error: "Invalid request." }, { status: 400 });
    const response = await fetch(new URL(path, services[service]), { method, body: method === "POST" ? form : undefined, cache: "no-store", signal: AbortSignal.timeout(service === "chat" ? 120000 : 30000) });
    const body = await response.text();
    return new Response(body, { status: response.status, headers: { "Content-Type": response.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Service unavailable or timed out. Check the service and try again." }, { status: 502 });
  }
}
