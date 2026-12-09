import { useEffect, useRef, type FormEventHandler } from "react";
import { UiIcon } from "@/components/ui/icon";
import { FileInput } from "@/components/ui/file-input";
import type { WorkbenchMessages } from "./messages";
import type { ActiveWorkbenchItem } from "./model";

function ChatImagePreview({ file, message = false }: { file: File; message?: boolean }) {
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const preview = URL.createObjectURL(file);
    const element = previewRef.current;
    if (element) element.style.backgroundImage = `url("${preview}")`;
    return () => {
      URL.revokeObjectURL(preview);
      if (element) element.style.backgroundImage = "";
    };
  }, [file]);

  return <div ref={previewRef} className={"attached-image-preview " + (message ? "message-image-preview" : "")} role="img" aria-label={"Preview of " + file.name} />;
}

export type ChatPanelProps = {
  persistentChat: boolean;
  activeItem: ActiveWorkbenchItem | null;
  message: string;
  file: File | null;
  fileInputKey: number;
  busy: boolean;
  error: string;
  messages: WorkbenchMessages;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onMessageChange: (value: string) => void;
  onFileChange: (file: File | null) => void;
  onRemoveFile: () => void;
  onDeleteConversation: () => void;
};

export function ChatPanel({
  persistentChat,
  activeItem,
  message,
  file,
  fileInputKey,
  busy,
  error,
  messages,
  onSubmit,
  onMessageChange,
  onFileChange,
  onRemoveFile,
  onDeleteConversation,
}: ChatPanelProps) {
  const currentConversation = activeItem?.kind === "chat" ? activeItem : null;
  const conversationMessages = currentConversation?.messages ?? [];
  const hasConversationAttachment = persistentChat && conversationMessages.some((message) => message.attachment);

  return (
    <>
      <div className="chat-stage" aria-live="polite">
        {(!currentConversation || conversationMessages.length === 0) && !busy && (
          <div className="chat-welcome">
            <div className="chat-welcome-icon">
              <UiIcon name="chat" />
            </div>
            <h1>{messages.chat.welcomeTitle}</h1>
            <p>{persistentChat ? messages.chat.persistentWelcomeDescription : messages.chat.welcomeDescription}</p>
          </div>
        )}
        {persistentChat && currentConversation && (
          <button className="text-action" type="button" disabled={busy} onClick={onDeleteConversation}>
            {messages.chat.deleteConversation}
          </button>
        )}
        {currentConversation && conversationMessages.length > 0 && (
          <div className="conversation">
            {conversationMessages.map((message) => message.role === "user" ? (
              <div className="user-turn" key={message.id}>
                <span className="turn-label">{messages.chat.userLabel}</span>
                <div className="user-message">
                  {message.attachment && (
                    <div className="user-attachment-preview">
                      {message.attachment.mediaType.startsWith("image/") ? (
                        message.attachment.previewFile ? (
                          <ChatImagePreview file={message.attachment.previewFile} message />
                        ) : (
                          // The owner-authorized route is private and cannot use a public image optimizer URL.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={"/api/conversations/" + encodeURIComponent(currentConversation.id) + "/messages/" + encodeURIComponent(message.id) + "/attachment"}
                            alt={message.attachment.filename}
                            loading="lazy"
                          />
                        )
                      ) : (
                        <div className="user-attachment-document">
                          <UiIcon name="ocr" />
                          <span>{message.attachment.filename}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {message.content}
                </div>
              </div>
            ) : (
              <div className="assistant-turn" key={message.id}>
                <div className="assistant-avatar">
                  <UiIcon name="chat" />
                </div>
                <div>
                  <span className="turn-label">{messages.chat.assistantLabel}</span>
                  <p>{message.content}</p>
                  <button className="text-action" type="button" onClick={() => void navigator.clipboard.writeText(message.content)}>
                    {messages.chat.copyResponse}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {busy && <div className="chat-pending" role="status">{messages.chat.pending}</div>}
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
      <form className="chat-composer-wrap" onSubmit={onSubmit}>
        <div className="chat-composer">
          <textarea
            id="message"
            aria-label={messages.chat.messageLabel}
            value={message}
            disabled={busy}
            onChange={(event) => onMessageChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={messages.chat.messagePlaceholder}
            required
            maxLength={10000}
          />
          {file && (
            <div className="attached-file">
              {file.type.startsWith("image/") ? <ChatImagePreview file={file} /> : <div className="attached-image-placeholder" aria-hidden="true"><UiIcon name="ocr" /></div>}
              <div className="attached-file-details">
                <span>{file.name}</span>
                <small>{file.type || "Document"}</small>
              </div>
              <button type="button" disabled={busy} onClick={onRemoveFile} aria-label={messages.chat.removeAttachment}>×</button>
            </div>
          )}
          <div className="composer-actions">
            <label
              className="attach-button"
              htmlFor="chat-file"
              title={hasConversationAttachment ? messages.chat.oneAttachmentLimit : messages.chat.attachFile}
              aria-disabled={busy || hasConversationAttachment}
            >
              <UiIcon name="plus" />
              <span>{messages.chat.attachLabel}</span>
            </label>
            <FileInput
              key={fileInputKey}
              className="visually-hidden"
              id="chat-file"
              disabled={busy || hasConversationAttachment}
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              onFileChange={onFileChange}
            />
            <button className="send-button" type="submit" disabled={busy || !message.trim()} aria-label={messages.tools.chat.actionLabel}>
              <UiIcon name="arrow" />
            </button>
          </div>
        </div>
        <p className="composer-note">
          {persistentChat ? messages.chat.persistentMemoryNotice : messages.chat.memoryNotice}
          {" "}{persistentChat ? messages.chat.attachmentHint : messages.chat.demoAttachmentHint}
        </p>
      </form>
    </>
  );
}
