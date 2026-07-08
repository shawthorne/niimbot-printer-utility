import {
  ImageEncoder,
  LabelType,
  Utils,
  type AbstractPrintTask,
  type NiimbotAbstractClient,
  type PrintProgressEvent,
  type PrintTaskName,
  type PrinterModelMeta,
} from "@mmote/niimbluelib";
import type { LabelProps, PreviewPropsOffset } from "$/types";
import { CustomCanvas } from "$/fabric-object/custom_canvas";
import { LabelDesignerObjectHelper } from "$/utils/label_designer_object_helper";
import { atkinson, bayer, invert, threshold } from "$/utils/post_process";
import { LocalStoragePersistence } from "$/utils/persistence";

export type ResolvedPreviewProps = {
  postProcess: "threshold" | "dither" | "bayer";
  postProcessInvert: boolean;
  threshold: number;
  quantity: number;
  density: number;
  speed: 0 | 1;
  labelType: LabelType;
  printTaskName: PrintTaskName;
  offset: PreviewPropsOffset;
};

export const loadResolvedPreviewProps = (
  printerMeta?: PrinterModelMeta,
  detectedPrintTaskName?: PrintTaskName,
): ResolvedPreviewProps => {
  const saved = LocalStoragePersistence.loadSavedPreviewProps();

  return {
    postProcess: saved?.postProcess ?? "threshold",
    postProcessInvert: saved?.postProcessInvert ?? false,
    threshold: saved?.threshold ?? 140,
    quantity: saved?.quantity ?? 1,
    density: saved?.density ?? printerMeta?.densityDefault ?? 3,
    speed: saved?.speed ?? 1,
    labelType: saved?.labelType ?? LabelType.WithGaps,
    printTaskName: saved?.printTaskName ?? detectedPrintTaskName ?? "B1",
    offset: saved?.offset ?? { x: 0, y: 0, offsetType: "inner" },
  };
};

export const renderImageFileToPrintCanvas = async (
  file: File,
  labelProps: LabelProps,
  previewProps: ResolvedPreviewProps,
): Promise<HTMLCanvasElement> => {
  const fabricCanvas = new CustomCanvas(undefined, {
    width: labelProps.size.width,
    height: labelProps.size.height,
  });

  fabricCanvas.setCustomBackground(false);
  fabricCanvas.setHighlightMirror(false);
  fabricCanvas.setLabelProps(labelProps);

  await LabelDesignerObjectHelper.addImageFile(fabricCanvas, file);
  await fabricCanvas.createMirroredObjects();
  fabricCanvas.requestRenderAll();

  const sourceCanvas = fabricCanvas.toCanvasElement();
  fabricCanvas.dispose();

  return applyPreviewPropsToCanvas(sourceCanvas, previewProps);
};

export const applyPreviewPropsToCanvas = (
  sourceCanvas: HTMLCanvasElement,
  previewProps: ResolvedPreviewProps,
): HTMLCanvasElement => {
  const output = document.createElement("canvas");
  const sourceContext = sourceCanvas.getContext("2d")!;
  let imageData = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);

  if (previewProps.postProcess === "threshold") {
    imageData = threshold(imageData, previewProps.threshold);
  } else if (previewProps.postProcess === "dither") {
    imageData = atkinson(imageData, previewProps.threshold);
  } else if (previewProps.postProcess === "bayer") {
    imageData = bayer(imageData, previewProps.threshold);
  }

  if (previewProps.postProcessInvert) {
    imageData = invert(imageData);
  }

  const { offset } = previewProps;
  const outputContext = output.getContext("2d")!;

  if (offset.offsetType === "inner") {
    output.width = imageData.width;
    output.height = imageData.height;
    outputContext.fillStyle = "white";
    outputContext.fillRect(0, 0, output.width, output.height);
    outputContext.putImageData(imageData, offset.x, offset.y);
  } else {
    output.width = imageData.width + Math.abs(offset.x);
    output.height = imageData.height + Math.abs(offset.y);
    outputContext.fillStyle = "white";
    outputContext.fillRect(0, 0, output.width, output.height);
    outputContext.putImageData(imageData, Math.max(offset.x, 0), Math.max(offset.y, 0));
  }

  return output;
};

export const printRenderedCanvas = async (
  client: NiimbotAbstractClient,
  canvas: HTMLCanvasElement,
  labelProps: LabelProps,
  previewProps: ResolvedPreviewProps,
  onProgress?: (progress: number) => void,
): Promise<void> => {
  client.stopHeartbeat();

  let currentPrintTask: AbstractPrintTask | undefined;

  try {
    currentPrintTask = client.abstraction.newPrintTask(previewProps.printTaskName, {
      totalPages: previewProps.quantity,
      density: previewProps.density,
      speed: previewProps.speed,
      labelType: previewProps.labelType,
      statusPollIntervalMs: 100,
      statusTimeoutMs: 8_000,
    });

    const encoded = ImageEncoder.encodeCanvas(canvas, labelProps.printDirection);
    await currentPrintTask.printInit();
    await currentPrintTask.printPage(encoded, previewProps.quantity);

    const listener = (e: PrintProgressEvent) => {
      onProgress?.(Math.floor((e.page / previewProps.quantity) * ((e.pagePrintProgress + e.pageFeedProgress) / 2)));
    };

    client.on("printprogress", listener);

    try {
      await currentPrintTask.waitForFinished();
    } finally {
      client.off("printprogress", listener);
    }

    await currentPrintTask.printEnd();
  } finally {
    client.startHeartbeat();
  }
};

export const printImageFiles = async (
  files: File[],
  labelProps: LabelProps,
  client: NiimbotAbstractClient,
  printerMeta: PrinterModelMeta | undefined,
  pageDelayMs: number,
  callbacks: {
    onImageStart?: (index: number, file: File) => void;
    onImageProgress?: (progress: number) => void;
    onImageComplete?: (index: number) => void;
  },
): Promise<void> => {
  const previewProps = loadResolvedPreviewProps(printerMeta, client.getPrintTaskType());

  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    callbacks.onImageStart?.(index, file);

    const canvas = await renderImageFileToPrintCanvas(file, labelProps, previewProps);
    await printRenderedCanvas(client, canvas, labelProps, previewProps, callbacks.onImageProgress);

    callbacks.onImageComplete?.(index);

    if (pageDelayMs > 0 && index < files.length - 1) {
      await Utils.sleep(pageDelayMs);
    }
  }
};
