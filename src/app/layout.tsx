import "./globals.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "LookAround Social", template: "%s · LookAround Social" },
  description: "Plan, create, approve, schedule and publish social posts for every LookAround brand.",
  robots: { index: false, follow: false },
  // App has its own dark mode; stop Dark Reader from recolouring it on top.
  other: { "darkreader-lock": "true" },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const theme = (await cookies()).get("las_theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="en-IN" data-theme={theme}>
      <body>
        <Providers mode={theme}>{children}</Providers>
      </body>
    </html>
  );
}
