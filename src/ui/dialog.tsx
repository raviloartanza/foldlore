"use client";

/**
 * A question that waits for its answer before anything else (DESIGN.md, Interface Components:
 * Dialog): modal, so that the focus stays inside, and left by Escape.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";

export function Dialog({
  heading,
  onClose,
  actions,
  children,
}: {
  heading: string;
  /** It is left unanswered: by Escape. */
  onClose: () => void;
  /** The answers; the one with `data-autofocus` has the keyboard at the start. */
  actions: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const made = dialog.current!;
    made.showModal();
    made.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => made.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      role="alertdialog"
      aria-labelledby={`${id}-heading`}
      aria-describedby={`${id}-said`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={`${id}-heading`}>{heading}</h2>
      <div id={`${id}-said`}>{children}</div>
      <div className="dialog-actions">{actions}</div>
    </dialog>
  );
}
