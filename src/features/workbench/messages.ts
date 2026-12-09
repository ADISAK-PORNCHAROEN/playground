import type { TaskService, TaskStatus, WorkbenchService } from "./model";

type ToolMessages = {
  title: string;
  subtitle: string;
  actionLabel: string;
  fileHint: string;
  badge: string;
};

export type WorkbenchMessages = {
  tools: Record<WorkbenchService, ToolMessages>;
  navigation: {
    newChat: string;
    newTask: string;
    brandTagline: string;
    workspace: string;
    workspaceSection: string;
    toolsAriaLabel: string;
    recentChats: string;
    recentTasks: string;
    noHistoryYet: string;
    recentChatsEmpty: string;
    recentTasksEmpty: string;
    searchHistory: string;
    filterHistoryByStatus: string;
    allStatuses: string;
    noMatchingHistory: string;
    loadMoreHistory: string;
    personalWorkspace: string;
    backToOverview: string;
    sidebarLabel: string;
    language: string;
    english: string;
    thai: string;
    closeSidebar: string;
    openSidebar: string;
    signOut: string;
  };
  chat: {
    welcomeTitle: string;
    welcomeDescription: string;
    userLabel: string;
    assistantLabel: string;
    copyResponse: string;
    pending: string;
    persistentMemoryNotice: string;
    persistentWelcomeDescription: string;
    attachmentHint: string;
    oneAttachmentLimit: string;
    demoAttachmentHint: string;
    deleteConversation: string;
    deleteConversationConfirm: string;
    messageLabel: string;
    messagePlaceholder: string;
    removeAttachment: string;
    attachFile: string;
    attachLabel: string;
    memoryNotice: string;
  };
  task: {
    currentTask: string;
    uploadFile: string;
    chooseFileDescription: string;
    chooseFile: string;
    browseFiles: string;
    filesSentNotice: string;
    working: string;
    status: string;
    submitted: string;
    progress: {
      title: string;
      descriptions: Record<TaskStatus, string>;
      stages: {
        queued: string;
        submitting: string;
        processing: Record<TaskService, string>;
        capturing: string;
        completed: string;
      };
    };
    refreshStatus: string;
    viewResult: string;
    result: string;
    resultReady: string;
    resultPending: string;
    copy: string;
    downloadText: string;
    resultEmptyTitle: string;
    resultEmptyDescription: string;
    historyNotice: string;
    statusLabels: Record<TaskStatus, string>;
    submissionUnknownDescription: string;
    partialResult: string;
    resultUnavailable: string;
    refreshRecentTasks: string;
    retryTask: string;
    retryConfirm: string;
    retryPartialOcr: string;
    retryPartialOcrConfirm: string;
    deleteTask: string;
    deleteConfirm: string;
    duplicateFoundTitle: string;
    duplicateFoundDescription: string;
    duplicateUploadInProgress: string;
    openExistingWork: string;
    createAnotherWork: string;
    cancelDuplicateUpload: string;
  };
  errors: {
    historyUnavailable: string;
    historySaveFailed: string;
    unexpectedResponse: string;
    serviceFailed: string;
    statusRefreshFailed: string;
    submissionUnknown: string;
    messageTooLarge: string;
  };
};

export const englishWorkbenchMessages: WorkbenchMessages = {
  tools: {
    chat: {
      title: "AI Chat",
      subtitle: "Ask a question or attach a document to get started.",
      actionLabel: "Send message",
      fileHint: "TXT, PDF, JPG or PNG · optional",
      badge: "CHAT",
    },
    ocr: {
      title: "Document OCR",
      subtitle: "Extract text from your documents and images.",
      actionLabel: "Extract text",
      fileHint: "PDF, JPG or PNG · up to 20 MB",
      badge: "DOCUMENT",
    },
    stt: {
      title: "Speech to text",
      subtitle: "Turn an audio recording into a readable transcript.",
      actionLabel: "Transcribe audio",
      fileHint: "Audio or MP4 video · Turbo model · up to 64 MiB",
      badge: "TURBO",
    },
  },
  navigation: {
    newChat: "New chat",
    newTask: "New task",
    brandTagline: "AI WORKSPACE",
    workspace: "Workspace",
    workspaceSection: "WORKSPACE",
    toolsAriaLabel: "Tools",
    recentChats: "RECENT CHATS",
    recentTasks: "RECENT TASKS",
    noHistoryYet: "No history yet.",
    recentChatsEmpty: "Your recent chats will appear here.",
    recentTasksEmpty: "Your recent tasks will appear here.",
    searchHistory: "Search history",
    filterHistoryByStatus: "Filter history by status",
    allStatuses: "All statuses",
    noMatchingHistory: "No history matches these filters.",
    loadMoreHistory: "Load more history",
    personalWorkspace: "Personal workspace",
    backToOverview: "Back to overview",
    sidebarLabel: "Workspace sidebar",
    language: "LANGUAGE",
    english: "English",
    thai: "ไทย",
    closeSidebar: "Close sidebar",
    openSidebar: "Open sidebar",
    signOut: "Sign out",
  },
  chat: {
    welcomeTitle: "What can I help with?",
    welcomeDescription: "Ask a question or add a document to get started.",
    userLabel: "You",
    assistantLabel: "Playground",
    copyResponse: "Copy response",
    pending: "Thinking…",
    persistentMemoryNotice: "Playground sends up to 40 previous messages plus your new message in one prompt. Chat may not use earlier turns in its reply.",
    persistentWelcomeDescription: "Ask a question to start this conversation.",
    attachmentHint: "One file per conversation. Playground keeps a private copy until you delete the conversation. The configured Chat API receives your prompt and attached file, forwards the file to OCR, and stores files and extracted text without owner scoping or a verified cleanup policy. The provider's billing and retention tier is unverified. Files are sent only with the turn you attach them. Use synthetic or non-sensitive content only.",
    oneAttachmentLimit: "This conversation already has a file. Start a new conversation to attach another.",
    demoAttachmentHint: "In local demo, attachments are not saved in chat history.",
    deleteConversation: "Delete conversation",
    deleteConversationConfirm: "Delete this conversation and all of its messages? This cannot be undone.",
    messageLabel: "Your message",
    messagePlaceholder: "Ask anything...",
    removeAttachment: "Remove attachment",
    attachFile: "Attach a file",
    attachLabel: "Attach",
    memoryNotice: "Each question is independent; chat memory is not available yet. Enter to send · Shift + Enter for a new line",
  },
  task: {
    currentTask: "Current task",
    uploadFile: "Upload a file",
    chooseFileDescription: "Choose a file and we’ll take it from there.",
    chooseFile: "Choose a file to upload",
    browseFiles: "Browse files",
    filesSentNotice: "Files are sent to the connected service.",
    working: "Working…",
    status: "TASK STATUS",
    submitted: "submitted",
    progress: {
      title: "Processing progress",
      descriptions: {
        queued: "Waiting for a worker to pick up this job.",
        submitting: "Sending the file to the connected service.",
        "submission-unknown": "We could not confirm whether the service accepted this job. Check recent tasks before uploading again.",
        running: "The connected service is processing your file.",
        capturing: "Fetching and saving the result.",
        completed: "The result is ready.",
        "partially-completed": "The result is ready, with some pages or segments unavailable.",
        failed: "This job did not finish. Your uploaded file remains available for a retry.",
        unknown: "The current job state is unavailable. Refresh the status to check again.",
      },
      stages: {
        queued: "Queued",
        submitting: "Sending to service",
        processing: { ocr: "Reading document", stt: "Transcribing audio" },
        capturing: "Saving result",
        completed: "Ready",
      },
    },
    refreshStatus: "Refresh status",
    viewResult: "View result",
    result: "Result",
    resultReady: "Your result is ready.",
    resultPending: "Your result will appear here.",
    copy: "Copy",
    downloadText: "Download TXT",
    resultEmptyTitle: "Nothing here yet",
    resultEmptyDescription: "Upload a file and view the result when processing is complete.",
    historyNotice: "Task details and results stay in history. Uploaded files are stored for processing; deleting a task requests file cleanup.",
    statusLabels: {
      queued: "Queued",
      submitting: "Submitting",
      "submission-unknown": "Submission uncertain",
      running: "Running",
      capturing: "Saving result",
      completed: "Completed",
      "partially-completed": "Partially completed",
      failed: "Failed",
      unknown: "Unknown status",
    },
    submissionUnknownDescription: "We could not confirm whether the upload was accepted. It was not retried. Check recent tasks before uploading again.",
    partialResult: "This task completed with some unavailable pages or segments.",
    resultUnavailable: "The service has not returned a result yet.",
    refreshRecentTasks: "Check recent tasks",
    retryTask: "Retry failed task",
    retryConfirm: "Retry this failed task? Processing may start again or resume checking the existing job.",
    retryPartialOcr: "Retry OCR task",
    retryPartialOcrConfirm: "Retry this OCR task? A new attempt will use the original file. Earlier pages stay available until the new results are ready.",
    deleteTask: "Delete task",
    deleteConfirm: "Delete this task and request cleanup of its stored files?",
    duplicateFoundTitle: "This file is already in your history",
    duplicateFoundDescription: "Open the existing work or choose to create a separate job for this file.",
    duplicateUploadInProgress: "An identical file is already uploading. Wait for it to finish, then choose whether to open it or create another job.",
    openExistingWork: "Open existing work",
    createAnotherWork: "Create a new job",
    cancelDuplicateUpload: "Cancel upload",
  },
  errors: {
    historyUnavailable: "History is unavailable. Check your database connection.",
    historySaveFailed: "Could not save this item to history. Check your database connection.",
    unexpectedResponse: "Unexpected response from service.",
    serviceFailed: "The service could not complete this request.",
    statusRefreshFailed: "Could not refresh job progress. The app will try again automatically.",
    submissionUnknown: "We could not confirm whether the upload was accepted. The task was not retried. Check recent tasks before uploading again.",
    messageTooLarge: "This message is too large to send. Shorten it and try again.",
  },
};

export type WorkbenchLocale = "en" | "th";
export type WorkbenchMessageCatalog = Record<WorkbenchLocale, WorkbenchMessages>;

export function isWorkbenchLocale(value: unknown): value is WorkbenchLocale {
  return value === "en" || value === "th";
}

const thaiWorkbenchMessages: WorkbenchMessages = {
  tools: {
    chat: {
      title: "แชต AI",
      subtitle: "ถามคำถามหรือแนบเอกสารเพื่อเริ่มต้น",
      actionLabel: "ส่งข้อความ",
      fileHint: "TXT, PDF, JPG หรือ PNG · ไม่บังคับ",
      badge: "แชต",
    },
    ocr: {
      title: "OCR เอกสาร",
      subtitle: "ดึงข้อความจากเอกสารและรูปภาพ",
      actionLabel: "ดึงข้อความ",
      fileHint: "PDF, JPG หรือ PNG · ไม่เกิน 20 MB",
      badge: "เอกสาร",
    },
    stt: {
      title: "แปลงเสียงเป็นข้อความ",
      subtitle: "แปลงไฟล์เสียงเป็นข้อความที่อ่านได้",
      actionLabel: "ถอดเสียง",
      fileHint: "ไฟล์เสียงหรือวิดีโอ MP4 · Turbo · ไม่เกิน 64 MiB",
      badge: "TURBO",
    },
  },
  navigation: {
    newChat: "แชตใหม่",
    newTask: "งานใหม่",
    brandTagline: "พื้นที่ทำงาน AI",
    workspace: "พื้นที่ทำงาน",
    workspaceSection: "พื้นที่ทำงาน",
    toolsAriaLabel: "เครื่องมือ",
    recentChats: "แชตล่าสุด",
    recentTasks: "งานล่าสุด",
    noHistoryYet: "ยังไม่มีประวัติ",
    recentChatsEmpty: "แชตล่าสุดของคุณจะแสดงที่นี่",
    recentTasksEmpty: "งานล่าสุดของคุณจะแสดงที่นี่",
    searchHistory: "ค้นหาประวัติ",
    filterHistoryByStatus: "กรองประวัติตามสถานะ",
    allStatuses: "ทุกสถานะ",
    noMatchingHistory: "ไม่พบประวัติที่ตรงกับตัวกรองนี้",
    loadMoreHistory: "โหลดประวัติเพิ่ม",
    personalWorkspace: "พื้นที่ทำงานส่วนตัว",
    backToOverview: "กลับไปหน้าภาพรวม",
    sidebarLabel: "แถบด้านข้างของพื้นที่ทำงาน",
    language: "ภาษา",
    english: "English",
    thai: "ไทย",
    closeSidebar: "ปิดแถบด้านข้าง",
    openSidebar: "เปิดแถบด้านข้าง",
    signOut: "ออกจากระบบ",
  },
  chat: {
    welcomeTitle: "วันนี้ให้ช่วยอะไรดี?",
    welcomeDescription: "ถามคำถามหรือแนบเอกสารเพื่อเริ่มต้น",
    userLabel: "คุณ",
    assistantLabel: "Playground",
    copyResponse: "คัดลอกคำตอบ",
    pending: "กำลังคิด…",
    persistentMemoryNotice: "Playground ส่งข้อความก่อนหน้าไม่เกิน 40 ข้อความพร้อมข้อความใหม่ของคุณเป็นพรอมป์เดียวต่อคำขอ Chat อาจไม่ใช้ข้อความก่อนหน้าในการตอบ",
    persistentWelcomeDescription: "พิมพ์คำถามเพื่อเริ่มบทสนทนานี้",
    attachmentHint: "แนบได้หนึ่งไฟล์ต่อบทสนทนา Playground เก็บสำเนาไว้แบบส่วนตัวจนกว่าคุณจะลบบทสนทนา Chat API ที่ตั้งค่าไว้ได้รับพรอมป์และไฟล์แนบ ส่งไฟล์ต่อไปยัง OCR และเก็บไฟล์กับข้อความที่ดึงได้โดยไม่มีการแยกตามเจ้าของหรือกำหนดนโยบายลบที่ตรวจสอบแล้ว ยังไม่ยืนยันระดับบริการและนโยบายเก็บข้อมูลของผู้ให้บริการ ไฟล์จะถูกส่งเฉพาะคำขอที่แนบไฟล์ โปรดใช้ข้อมูลสังเคราะห์หรือข้อมูลที่ไม่ละเอียดอ่อนเท่านั้น",
    oneAttachmentLimit: "บทสนทนานี้มีไฟล์แนบแล้ว หากต้องการแนบไฟล์อื่น ให้เริ่มบทสนทนาใหม่",
    demoAttachmentHint: "ในโหมดสาธิต ไฟล์แนบจะไม่ถูกบันทึกไว้ในประวัติแชต",
    deleteConversation: "ลบบทสนทนา",
    deleteConversationConfirm: "ลบบทสนทนานี้และข้อความทั้งหมดหรือไม่ การดำเนินการนี้ย้อนกลับไม่ได้",
    messageLabel: "ข้อความของคุณ",
    messagePlaceholder: "ถามได้เลย...",
    removeAttachment: "นำไฟล์แนบออก",
    attachFile: "แนบไฟล์",
    attachLabel: "แนบไฟล์",
    memoryNotice: "แต่ละคำถามแยกจากกัน ขณะนี้แชตยังไม่จดจำบริบท กด Enter เพื่อส่ง · Shift + Enter เพื่อขึ้นบรรทัดใหม่",
  },
  task: {
    currentTask: "งานปัจจุบัน",
    uploadFile: "อัปโหลดไฟล์",
    chooseFileDescription: "เลือกไฟล์ แล้วเริ่มทำงานได้เลย",
    chooseFile: "เลือกไฟล์ที่จะอัปโหลด",
    browseFiles: "เลือกไฟล์",
    filesSentNotice: "ไฟล์จะถูกส่งไปยังบริการที่เชื่อมต่อ",
    working: "กำลังทำงาน…",
    status: "สถานะงาน",
    submitted: "ส่งแล้ว",
    progress: {
      title: "ความคืบหน้าการประมวลผล",
      descriptions: {
        queued: "กำลังรอ worker รับงานนี้",
        submitting: "กำลังส่งไฟล์ไปยังบริการที่เชื่อมต่อ",
        "submission-unknown": "ยังยืนยันไม่ได้ว่าบริการรับงานหรือไม่ โปรดตรวจสอบงานล่าสุดก่อนอัปโหลดซ้ำ",
        running: "บริการกำลังประมวลผลไฟล์ของคุณ",
        capturing: "กำลังดึงและบันทึกผลลัพธ์",
        completed: "ผลลัพธ์พร้อมแล้ว",
        "partially-completed": "ผลลัพธ์พร้อมแล้ว แต่มีบางหน้าหรือบางช่วงที่ประมวลผลไม่ได้",
        failed: "งานนี้ไม่สำเร็จ ไฟล์ที่อัปโหลดยังคงอยู่และลองใหม่ได้",
        unknown: "ไม่สามารถอ่านสถานะล่าสุดได้ กดตรวจสอบสถานะเพื่อลองอีกครั้ง",
      },
      stages: {
        queued: "เข้าคิวแล้ว",
        submitting: "ส่งไปยังบริการ",
        processing: { ocr: "กำลังอ่านเอกสาร", stt: "กำลังถอดเสียง" },
        capturing: "กำลังบันทึกผล",
        completed: "พร้อมใช้งาน",
      },
    },
    refreshStatus: "ตรวจสอบสถานะ",
    viewResult: "ดูผลลัพธ์",
    result: "ผลลัพธ์",
    resultReady: "ผลลัพธ์ของคุณพร้อมแล้ว",
    resultPending: "ผลลัพธ์จะแสดงที่นี่",
    copy: "คัดลอก",
    downloadText: "ดาวน์โหลด TXT",
    resultEmptyTitle: "ยังไม่มีผลลัพธ์",
    resultEmptyDescription: "อัปโหลดไฟล์และดูผลลัพธ์เมื่อประมวลผลเสร็จ",
    historyNotice: "ประวัติเก็บรายละเอียดงานและผลลัพธ์ ไฟล์ที่อัปโหลดจะถูกจัดเก็บเพื่อประมวลผล และการลบงานจะเริ่มคำขอล้างไฟล์",
    statusLabels: {
      queued: "รอคิว",
      submitting: "กำลังส่งคำขอ",
      "submission-unknown": "ไม่ทราบผลการส่ง",
      running: "กำลังประมวลผล",
      capturing: "กำลังบันทึกผลลัพธ์",
      completed: "เสร็จสมบูรณ์",
      "partially-completed": "เสร็จบางส่วน",
      failed: "ไม่สำเร็จ",
      unknown: "ไม่ทราบสถานะ",
    },
    submissionUnknownDescription: "ไม่สามารถยืนยันได้ว่าบริการรับไฟล์แล้วหรือไม่ ระบบไม่ได้ส่งซ้ำ โปรดตรวจสอบงานล่าสุดก่อนอัปโหลดอีกครั้ง",
    partialResult: "งานนี้เสร็จเพียงบางส่วน บางหน้าหรือบางช่วงอาจไม่มีผลลัพธ์",
    resultUnavailable: "บริการยังไม่ส่งผลลัพธ์กลับมา",
    refreshRecentTasks: "ตรวจสอบงานล่าสุด",
    retryTask: "ลองงานที่ไม่สำเร็จอีกครั้ง",
    retryConfirm: "ลองงานนี้อีกครั้งหรือไม่ ระบบอาจเริ่มประมวลผลใหม่หรือตรวจสอบสถานะงานเดิมต่อ",
    retryPartialOcr: "ลองงาน OCR อีกครั้ง",
    retryPartialOcrConfirm: "ลองงาน OCR นี้อีกครั้งหรือไม่ ระบบจะใช้ไฟล์ต้นฉบับและเก็บหน้าที่ได้ไว้จนกว่าจะมีผลลัพธ์ใหม่",
    deleteTask: "ลบงาน",
    deleteConfirm: "ลบงานนี้และเริ่มล้างไฟล์ที่จัดเก็บหรือไม่",
    duplicateFoundTitle: "ไฟล์นี้อยู่ในประวัติแล้ว",
    duplicateFoundDescription: "เปิดงานเดิมหรือเลือกสร้างงานใหม่แยกต่างหากสำหรับไฟล์นี้",
    duplicateUploadInProgress: "มีการอัปโหลดไฟล์เดียวกันอยู่ รอให้เสร็จแล้วเลือกเปิดงานเดิมหรือสร้างงานใหม่",
    openExistingWork: "เปิดงานเดิม",
    createAnotherWork: "สร้างงานใหม่",
    cancelDuplicateUpload: "ยกเลิกการอัปโหลด",
  },
  errors: {
    historyUnavailable: "ไม่สามารถโหลดประวัติได้ โปรดตรวจสอบการเชื่อมต่อฐานข้อมูล",
    historySaveFailed: "บันทึกงานนี้ลงประวัติไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อฐานข้อมูล",
    unexpectedResponse: "ได้รับคำตอบจากบริการในรูปแบบที่ไม่คาดหมาย",
    serviceFailed: "บริการไม่สามารถดำเนินการตามคำขอนี้ได้",
    statusRefreshFailed: "ตรวจสอบความคืบหน้าไม่สำเร็จ ระบบจะลองตรวจสอบอีกครั้งโดยอัตโนมัติ",
    submissionUnknown: "ไม่สามารถยืนยันได้ว่าบริการรับไฟล์แล้วหรือไม่ ระบบไม่ได้ส่งซ้ำ โปรดตรวจสอบงานล่าสุดก่อนอัปโหลดอีกครั้ง",
    messageTooLarge: "ข้อความนี้ยาวเกินไป โปรดย่อข้อความแล้วลองอีกครั้ง",
  },
};

export const workbenchMessageCatalog: WorkbenchMessageCatalog = {
  en: englishWorkbenchMessages,
  th: thaiWorkbenchMessages,
};
