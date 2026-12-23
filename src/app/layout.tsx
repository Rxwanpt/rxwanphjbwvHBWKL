import type { Metadata } from "next";
import { Toaster } from "sonner";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Quản trị Xưởng Dịch vụ — Ô tô Đông Nam",
  description: "Hệ thống quản trị tay nghề, thi trắc nghiệm, KPI, bình xét lao động và thưởng vượt doanh số.",
  icons: {
    icon: [
      {
        url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%2322206E'/%3E%3Ctext x='50%25' y='55%25' dominant-baseline='middle' text-anchor='middle' font-family='Arial,sans-serif' font-size='26' font-weight='800' fill='%23ffffff'%3E%C4%90N%3C/text%3E%3C/svg%3E",
        type: "image/svg+xml",
      },
    ],
    apple: "/images/company-logo.jpeg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-background font-sans text-foreground">
        {children}
        <Toaster position="top-right" richColors closeButton duration={3500} />
      </body>
    </html>
  );
}
