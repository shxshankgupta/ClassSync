import type { Metadata } from "next";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClassSync — Virtual Chalkboard Studio",
  description: "Secure real-time collaborative chalkboard classroom",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full flex flex-col font-sans selection:bg-[#E8B84B] selection:text-[#1E3A2F]">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
