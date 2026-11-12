// LookAround Social mark: the GLA blue gradient tile with a "look around"
// ring and a broadcast dot. Placeholder until brand supplies a final logo.
export function Logo({ size = 38 }: { size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center bg-gradient-brand"
      style={{ width: size, height: size, borderRadius: size * 0.29, boxShadow: "0 6px 18px rgba(37,99,235,.25)" }}
      aria-hidden
    >
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="8" stroke="white" strokeWidth="2.4" strokeDasharray="38 12" strokeLinecap="round" />
        <circle cx="12" cy="12" r="3" fill="white" />
        <circle cx="19.2" cy="5.2" r="1.9" fill="#93C5FD" />
      </svg>
    </div>
  );
}
