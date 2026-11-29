import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "AI Playground", description: "A personal playground for chat, document OCR and speech to text." };
export default function RootLayout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
