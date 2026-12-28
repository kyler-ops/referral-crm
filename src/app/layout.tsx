import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Referral CRM", description: "Referral sources, client retention and revenue", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
