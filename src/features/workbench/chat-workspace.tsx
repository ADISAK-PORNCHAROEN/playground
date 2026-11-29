"use client";

import { ChatPanel } from "./chat-panel";
import { useWorkbenchContext } from "./workbench-context";

export function ChatWorkspace() {
  const { state, messages, persistentChat, requestConfirmation } = useWorkbenchContext();
  return <ChatPanel
    persistentChat={persistentChat}
    activeItem={state.activeItem}
    message={state.message}
    file={state.file}
    fileInputKey={state.fileInputKey}
    busy={state.busy}
    error={state.error}
    messages={messages}
    onSubmit={state.submit}
    onMessageChange={state.setMessage}
    onFileChange={state.setFile}
    onRemoveFile={state.removeFile}
    onDeleteConversation={() => requestConfirmation("delete-chat")}
  />;
}
