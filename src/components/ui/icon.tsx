import type { ReactNode } from "react";

export type UiIconName = "chat" | "ocr" | "stt" | "plus" | "upload" | "menu" | "arrow";

const paths: Record<UiIconName, ReactNode> = {
  chat: (
    <>
      <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.3-.7L5 19.5l1.2-3.6A7.5 7.5 0 1 1 20 11.5Z" />
      <path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" strokeWidth="2.5" />
    </>
  ),
  ocr: (
    <>
      <path d="M6 3.5h8l4 4V20H6z" />
      <path d="M14 3.5V8h4M9 12h6M9 15.5h6" />
    </>
  ),
  stt: <path d="M12 3v18M8 7v10M4 10v4M16 7v10M20 10v4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  upload: (
    <>
      <path d="M12 16V4m-4 4 4-4 4 4" />
      <path d="M5 15v4h14v-4" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
};

export function UiIcon({ name }: { name: UiIconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
