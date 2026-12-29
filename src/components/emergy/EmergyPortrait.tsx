/**
 * A still of the felt Emergy, rendered in Blender, for screens that should not
 * start WebGL (sign-in, onboarding). Only the happy mood is used there.
 */
export function EmergyPortrait({ size = 80 }: { size?: number }) {
  return (
    <>
      <style>{`
        @keyframes emg-portrait-float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-4px)} }
        .emg-portrait { animation: emg-portrait-float 3s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .emg-portrait { animation: none; } }
      `}</style>
      {/* eslint-disable-next-line @next/next/no-img-element -- a 13 KB pre-sized still */}
      <img
        src="/emergy/emergy-felt-v1-happy.webp"
        alt=""
        width={size}
        height={size}
        draggable={false}
        className="emg-portrait inline-block select-none"
      />
    </>
  )
}
