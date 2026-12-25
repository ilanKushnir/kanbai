"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** Flip the index-th GFM task checkbox in raw markdown text. */
export function toggleTask(raw: string, index: number): string {
  let i = -1;
  return raw.replace(/([-*+]|\d+\.)\s+\[( |x|X)\]/g, (m, bullet, mark) => {
    i++;
    if (i !== index) return m;
    return `${bullet} [${mark === " " ? "x" : " "}]`;
  });
}

type HastNode = { tagName?: string; properties?: Record<string, unknown>; children?: HastNode[] };
/** Number the checkboxes in document order, so a tick maps back to its line in the raw text. */
function numberCheckboxes() {
  return (tree: HastNode) => {
    let i = 0;
    const walk = (n: HastNode) => {
      if (n.tagName === "input" && n.properties?.type === "checkbox") n.properties["data-index"] = i++;
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

export function Markdown({
  content,
  className,
  onToggleCheckbox,
}: {
  content: string;
  className?: string;
  onToggleCheckbox?: (index: number) => void;
}) {
  return (
    // dir="auto": a note that starts in Hebrew/Arabic renders right-to-left,
    // even when it mixes in English words. LTR content is unaffected.
    <div dir="auto" className={cn("md", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[numberCheckboxes]}
        components={{
          input: (props) => {
            if (props.type === "checkbox") {
              const idx = Number((props as Record<string, unknown>)["data-index"]);
              return (
                <input
                  type="checkbox"
                  className="md-check"
                  aria-label="Checklist item"
                  checked={!!props.checked}
                  disabled={!onToggleCheckbox}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => onToggleCheckbox?.(idx)}
                />
              );
            }
            return <input {...props} />;
          },
          a: (props) => <a {...props} target="_blank" rel="noreferrer noopener" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
