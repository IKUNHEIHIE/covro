/** Keep the prompt legible while the short highlight travels around the frame. */
export function ActivityIcon({ active = false }: { active?: boolean }) {
  return (
    <svg
      className="activity-icon"
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="1.75" y="1.75" width="16.5" height="16.5" rx="3.6" />
      {active && (
        <rect
          className="activity-trace"
          x="1.75"
          y="1.75"
          width="16.5"
          height="16.5"
          rx="3.6"
          pathLength="100"
        />
      )}
      <path d="m6.1 7.2 2.8 2.8-2.8 2.8" />
      <path className="activity-cursor" d="M10.8 13h3.1" />
    </svg>
  );
}
