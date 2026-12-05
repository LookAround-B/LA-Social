"use client";

import type { ReactNode } from "react";
import { Theme } from "@astryxdesign/core/theme";
import { defaultThemeSlug, themes } from "@/astryx-themes";

/** The app theme forced into dark mode, for a panel that stays dark in both colour modes. */
export function DarkPanel({ children }: { children: ReactNode }) {
  return (
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      {children}
    </Theme>
  );
}
