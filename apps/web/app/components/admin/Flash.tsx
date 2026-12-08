"use client";

import { useEffect } from "react";

import { useToast } from "./AdminShell";

export function Flash({ message, onDone }: { message: string | null; onDone: () => void }) {
  const toast = useToast();
  useEffect(() => {
    if (!message) return;
    toast(message);
    onDone();
  }, [message, toast, onDone]);
  return null;
}
