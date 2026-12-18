import React from "react";
export const tileColors = {
  chat: "41 160 255",
  posts: "176 92 255",
  videos: "255 48 73",
  files: "255 161 33",
  stream: "255 58 154",
  voice: "18 207 171",
};

export function SectionArt({ kind }) {
  const index = Object.keys(tileColors).indexOf(kind);
  return (
    <span
      className="volume"
      aria-hidden="true"
      style={{
        "--rgb": tileColors[kind],
        "--art-x": (index % 3) * 50 + "%",
        "--art-y": index < 3 ? "0%" : "100%",
        "--delay": -index * 1.35 + "s",
      }}
    >
      <span className="art" />
    </span>
  );
}
