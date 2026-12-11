type PartialPanoramaData = {
  fullWidth?: number | null;
  fullHeight?: number | null;
  croppedWidth?: number | null;
  croppedHeight?: number | null;
  initialHeading?: number | null;
  initialPitch?: number | null;
};

export const getPartialPanoramaCenter = (panoData: PartialPanoramaData | undefined) => {
  const { fullWidth, fullHeight, croppedWidth, croppedHeight, initialHeading, initialPitch } = panoData ?? {};
  if (!croppedWidth || !croppedHeight || !fullWidth || !fullHeight) {
    return;
  }

  const isPartial = croppedWidth < fullWidth || croppedHeight < fullHeight;
  const hasInitialView = Number.isFinite(initialHeading) && Number.isFinite(initialPitch);
  if (!isPartial || hasInitialView) {
    return;
  }

  return { textureX: croppedWidth / 2, textureY: croppedHeight / 2 };
};
