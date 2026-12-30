const paths: Record<string, string> = {
  // Iconoir, MIT; pinned provenance in public/design/iconoir.
  settings:
    "M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z M19.6224 10.3954L18.5247 7.7448L20 6L18 4L16.2647 5.48295L13.5578 4.36974L12.9353 2H10.981L10.3491 4.40113L7.70441 5.51596L6 4L4 6L5.45337 7.78885L4.3725 10.4463L2 11V13L4.40111 13.6555L5.51575 16.2997L4 18L6 20L7.79116 18.5403L10.397 19.6123L11 22H13L13.6045 19.6132L16.2551 18.5155C16.6969 18.8313 18 20 18 20L20 18L18.5159 16.2494L19.6139 13.598L21.9999 12.9772L22 11L19.6224 10.3954Z",
  home: "M3 10 12 3l9 7v11h-6v-7H9v7H3Z",
  people:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M20 21v-2a4 4 0 0 0-3-3.87M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 3a4 4 0 0 1 0 8",
  message:
    "M21 15a3 3 0 0 1-3 3H8l-5 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3ZM7 8h10M7 12h7",
  mail: "M3 4h18v16H3ZM3 5l9 8 9-8",
  calendar: "M3 5h18v16H3ZM7 2v6M17 2v6M3 10h18",
  image: "M3 3h18v18H3ZM3 17l6-6 4 4 3-3 5 5M16 7h.01",
  upload: "M12 16V3M7 8l5-5 5 5M3 16v5h18v-5",
  file: "M14 2H4v20h16V8ZM14 2v6h6M8 13h8M8 17h8",
  wallet: "M3 5h18v15H3ZM16 10h5v5h-5ZM3 5V3h15",
  chart: "M3 3v18h18M7 17v-5M12 17V7M17 17v-9",
  shield: "M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6ZM8 12l3 3 5-6",
  profile: "M20 21v-2a7 7 0 0 0-14 0v2M13 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  search: "M21 21l-5-5M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15",
  arrow: "M5 12h14M13 6l6 6-6 6",
  external: "M14 3h7v7M21 3l-9 9M10 3H3v18h18v-7",
  chevron: "m9 5 7 7-7 7",
  menu: "M4 6h16M4 12h16M4 18h16",
  panel: "M3 3h18v18H3ZM9 3v18M15 9l-3 3 3 3",
  close: "m6 6 12 12M6 18 18 6",
  edit: "m4 16-1 5 5-1L20 8l-4-4ZM14 6l4 4",
  check: "m5 12 4 4L19 6",
  eye: "M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  eyeOff:
    "M9.88 9.88a3 3 0 1 0 4.24 4.24m-4.24-4.24L3 3m7.24 7.24 5.76 5.76M21 21l-3.24-3.24M2 12s3-7 10-7c2.32 0 4.4 1 6.09 2.57M14.12 14.12A7.03 7.03 0 0 1 12 15c-3.87 0-7-3-7-3a13.3 13.3 0 0 1 2.37-2.73",
};

/** One stroke, grid and size for navigation and portal utility icons. */
export function PortalIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  return (
    <svg
      className={className ? `portal-icon ${className}` : "portal-icon"}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[name] ?? paths.file} />
    </svg>
  );
}
