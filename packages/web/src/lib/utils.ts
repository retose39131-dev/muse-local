import type { ClassValue } from "clsx";
import { clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Muse's measured typography scale lives in `styles.css` as custom utilities
 * (`text-footnote-medium`, `text-title-3-emphasized`, …). Tailwind Merge cannot
 * infer that these are font sizes, so by default it treats them as text colors
 * and drops classes like `text-white` from buttons whenever a custom size is
 * applied. Register every custom font-size utility explicitly.
 */
export const MUSE_FONT_SIZE_UTILITIES = [
  "text-title-1-emphasized",
  "text-title-2-medium",
  "text-title-3",
  "text-title-3-medium",
  "text-title-3-emphasized",
  "text-subheadline",
  "text-subheadline-medium",
  "text-subheadline-emphasized",
  "text-subheadline-large",
  "text-subheadline-large-medium",
  "text-footnote",
  "text-footnote-medium",
  "text-body-muse",
  "text-body-medium-muse",
  "text-body-emphasized",
  "text-body-status",
  "text-response",
  "text-caption-1",
  "text-caption-1-emphasized",
  "text-caption-2",
  "text-page-title",
] as const;

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [...MUSE_FONT_SIZE_UTILITIES],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
