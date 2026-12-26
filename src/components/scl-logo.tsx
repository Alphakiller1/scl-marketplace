"use client";

import { SCL_LOGO_PATHS } from "@/lib/scl-logo-paths";
import { useId } from "react";

/**
 * SCL trophy mark — pink→blue brand gradient (conviction → navigation).
 * Token-driven so it follows dark/light pink/blue values.
 */
export function SclLogo({ className }: { className?: string }) {
  const gradId = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      role="img"
      aria-label="SCL"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="6"
          y1="4"
          x2="26"
          y2="28"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="var(--scl-pink)" />
          <stop offset="50%" stopColor="var(--scl-pink)" />
          <stop offset="100%" stopColor="var(--scl-blue)" />
        </linearGradient>
      </defs>
      {/* crown — conviction pink */}
      <path d={SCL_LOGO_PATHS.crown} fill="var(--scl-pink)" />
      {/* cup bowl */}
      <path d={SCL_LOGO_PATHS.bowl} fill={`url(#${gradId})`} />
      {/* handles */}
      <path
        d={SCL_LOGO_PATHS.handles}
        stroke={`url(#${gradId})`}
        strokeWidth="1.7"
        strokeLinecap="round"
        fill="none"
      />
      {/* stem + base — resolve into navigation blue */}
      <path d={SCL_LOGO_PATHS.stem} fill="var(--scl-blue)" />
      <path d={SCL_LOGO_PATHS.base} fill="var(--scl-blue)" />
    </svg>
  );
}
