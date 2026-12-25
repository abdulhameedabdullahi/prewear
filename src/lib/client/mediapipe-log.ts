"use client";

/**
 * MediaPipe's WebAssembly runtime writes its own status lines ("INFO: Created TensorFlow Lite
 * XNNPACK delegate for CPU.") through console.error. They aren't errors, but the Next.js dev
 * overlay shows every console.error as one. Installed once, before MediaPipe loads: drops only
 * lines that start with "INFO:", and passes everything else through unchanged.
 */
let installed = false;

export function quietMediapipeInfo() {
  if (installed || typeof console === "undefined") return;
  installed = true;
  const error = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].startsWith("INFO:")) return;
    error(...args);
  };
}
