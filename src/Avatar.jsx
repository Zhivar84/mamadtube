import React, { useState, useEffect } from "react";

export function displayLabel(person) {
  return person?.displayName || person?.name || "";
}

export function avatarUrl(person) {
  if (!person?.avatar) return null;
  const query = new URLSearchParams();
  if (person.avatarMedia) query.set("media", person.avatarMedia);
  return "/api/file/" + person.avatar + (query.size ? "?" + query : "");
}

export function Avatar({ person, className = "avatar", style, children }) {
  const src = avatarUrl(person);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const initial = Array.from(displayLabel(person) || "?")[0];
  return (
    <span className={className + (src && !failed ? " has-photo" : "")} style={style}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        initial
      )}
      {children}
    </span>
  );
}
