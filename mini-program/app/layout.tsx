import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "小程序 Vibe Studio｜操作与手机预览",
  description: "把小程序需求拆成可执行节点，并在操作平台旁实时查看手机预览。",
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
