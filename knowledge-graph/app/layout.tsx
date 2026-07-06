import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kid Vibe 知识星图",
  description: "面向孩子的互动知识演示工作台：物理、数学、英语、生物、地理、化学与天文。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
