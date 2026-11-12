import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: { default: "LookAround Social", template: "%s · LookAround Social" },
  description: "Plan, create, approve, schedule and publish social posts for every LookAround brand.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const theme = (await cookies()).get("las_theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="en-IN" className={`${poppins.variable} ${theme === "dark" ? "dark" : ""} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
