import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "小搭 Studio｜图形化 Vibe Coding",
  description: "把 Prompt 拆成可点击节点，并让代码文件逐步落盘的少儿创作工作台。",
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
