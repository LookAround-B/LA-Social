// LookAround Social mark (public/logo.svg). Placeholder until brand supplies a final logo.
export function Logo({ size = 38 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- static SVG mark
  return <img src="/logo.svg" width={size} height={size} alt="" aria-hidden />;
}
