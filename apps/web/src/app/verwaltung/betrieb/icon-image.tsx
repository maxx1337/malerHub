import { type Crop, cropRect } from "@/lib/branding-form";

export interface PickedImage {
  file: File;
  url: string;
  width: number;
  height: number;
}

export type PickedIcon = PickedImage & { crop: Crop };

/** Gewählter Ausschnitt eines noch nicht gesendeten Bildes. Füllt ein quadratisches Elternelement. */
export function CroppedImage({ image }: { image: PickedIcon }) {
  const { left, top, side } = cropRect(image.width, image.height, image.crop);
  const percent = (value: number) => `${(value / side) * 100}%`;
  return (
    <span className="relative block size-full overflow-hidden">
      {/* biome-ignore lint/performance/noImgElement: lokale Datei (blob:), nichts zu optimieren */}
      <img
        src={image.url}
        alt=""
        className="absolute max-w-none"
        style={{
          width: percent(image.width),
          height: percent(image.height),
          left: percent(-left),
          top: percent(-top),
        }}
      />
    </span>
  );
}
