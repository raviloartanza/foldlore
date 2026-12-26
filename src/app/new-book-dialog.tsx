"use client";

/**
 * What is asked before a new book takes the old one's place (PRD FR-09; DESIGN.md, Voice and
 * Tone): the book by its title, and how much is written in it.
 */
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";

/** What will be gone, in a sentence that reads with or without a title and any filled page. */
function goodbye(title: string, filled: number) {
  const named = title ? `‘${title}’` : "This book";
  if (!filled) return `${named} is gone for good.`;
  return `${named} and its ${filled} filled ${filled === 1 ? "page" : "pages"} are gone for good.`;
}

export function NewBookDialog({
  title,
  filled,
  busy,
  onStart,
  onKeep,
}: {
  title: string;
  /** Its pages that hold something. */
  filled: number;
  /** The new book is being stored. */
  busy: boolean;
  onStart: () => void;
  onKeep: () => void;
}) {
  return (
    <Dialog
      heading="Start a new book?"
      onClose={onKeep}
      actions={
        <>
          <Button variant="danger" className="px-4" busy={busy} onClick={onStart}>
            Start a new book
          </Button>
          <Button className="px-4" data-autofocus disabled={busy} onClick={onKeep}>
            Keep this one
          </Button>
        </>
      }
    >
      <p>{goodbye(title, filled)}</p>
    </Dialog>
  );
}
