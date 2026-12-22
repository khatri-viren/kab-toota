"use client";

import { useState } from "react";

export function CopyCommand({ lines }: { lines: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = lines.join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="command">
      <pre>
        {lines.map((l) => (
          <span key={l} className="command-line">
            <span className="command-prompt" aria-hidden="true">
              ${" "}
            </span>
            {l}
            {"\n"}
          </span>
        ))}
      </pre>
      <button type="button" className="pill pill-quiet command-copy" onClick={copy}>
        <span aria-live="polite">{copied ? "Copied" : "Copy commands"}</span>
      </button>
    </div>
  );
}
