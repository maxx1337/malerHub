"use client";
import { useState } from "react";
import { CameraCapture } from "@/components/camera-capture";
import { Notice } from "@/components/ui";

/** Kamera ausprobieren. Das Foto wird nirgends gespeichert. */
export function CameraCheck() {
  const [ok, setOk] = useState(false);
  return (
    <>
      <p>Probefoto machen – es wird nicht gespeichert.</p>
      <CameraCapture confirmLabel="Fertig" onCapture={() => setOk(true)} />
      {ok && <Notice tone="success">Die Kamera funktioniert.</Notice>}
    </>
  );
}
