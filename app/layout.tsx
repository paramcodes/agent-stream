import type { Metadata } from "next";
import { SessionProvider } from "@/client/session-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Console",
  description: "Real-time event-driven agent chat client",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
