import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Novel Studio — AI Writing Workspace",
  description: "A focused workspace for planning, writing, and developing long-form fiction with AI.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
