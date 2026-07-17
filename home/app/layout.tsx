import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KIDVIBE｜统一作品入口",
  description:
    "KIDVIBE 的统一门户，收录网页制作、小程序制作、知识图谱、Agent Workflow 和马里奥 Demo。",
  icons: {
    icon: "/future-emergence-hero.png",
    shortcut: "/future-emergence-hero.png",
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
