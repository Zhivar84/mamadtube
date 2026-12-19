import React from "react";

// The images share a 3:1 composition. Place highlights in image coordinates
// so they stay on the reflections as the viewport changes.
const ripples = Array.from({ length: 24 }, (_, i) => {
  const nearCabin = i % 4 === 0;
  const depth = ((i * 17) % 29) / 29;
  return {
    top: (nearCabin ? 73 : 69) + depth * 24 + "%",
    left:
      (nearCabin ? 82.8 : 67.9) +
      Math.sin(i * 2.7) * (0.55 + depth * 1.6) +
      "%",
    width: (0.32 + depth * 0.91) * (nearCabin ? 0.55 : 1) + "%",
    animationDelay: -i * 0.85 + "s",
    animationDuration: 2.6 + (i % 6) * 0.57 + "s",
  };
});

export default function Landscape() {
  return (
    <div className="scenery" aria-hidden="true">
      <div className="sweep">
        <div className="terrain">
          {ripples.map((style, i) => (
            <i key={i} style={style} />
          ))}
        </div>
      </div>
    </div>
  );
}
