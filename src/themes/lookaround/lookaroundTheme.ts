import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

// GoLookAround brand: blue #2563EB accent, Poppins, ink #13152B on a #F4F5FA page, soft 18px cards.
export const lookaroundTheme = defineTheme({
  name: "lookaround",
  extends: neutralTheme,
  // next/font loads Poppins under its own name, exposed as --font-poppins on <html>.
  typography: {
    body: { family: "Poppins", fallbacks: "ui-sans-serif, system-ui, sans-serif" },
    heading: { family: "Poppins", fallbacks: "ui-sans-serif, system-ui, sans-serif" },
  },
  radius: { base: 6, multiplier: 1 },
  tokens: {
    "--color-accent": ["#2563eb", "#3b82f6"],
    "--color-on-accent": ["#ffffff", "#ffffff"],
    "--color-background-body": ["#f4f5fa", "#0b0d14"],
    "--color-background-surface": ["#ffffff", "#161922"],
    "--color-text-primary": ["#13152b", "#f2f3f8"],
    "--color-text-secondary": ["#5b5e77", "#b7bbd1"],
  },
});
