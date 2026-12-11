import { getPartialPanoramaCenter } from '#lib/utils/panorama.ts';

describe(getPartialPanoramaCenter.name, () => {
  const partial = { fullWidth: 8000, fullHeight: 4000, croppedWidth: 4000, croppedHeight: 2000 };

  it('centers a partial panorama without an initial view', () => {
    expect(getPartialPanoramaCenter(partial)).toEqual({ textureX: 2000, textureY: 1000 });
  });

  it('centers a partial panorama whose XMP has no initial view values', () => {
    expect(getPartialPanoramaCenter({ ...partial, initialHeading: null, initialPitch: null })).toEqual({
      textureX: 2000,
      textureY: 1000,
    });
  });

  it('keeps the initial view of a partial panorama', () => {
    expect(getPartialPanoramaCenter({ ...partial, initialHeading: 90, initialPitch: 0 })).toBeUndefined();
  });

  it('leaves a full panorama alone', () => {
    expect(getPartialPanoramaCenter({ ...partial, croppedWidth: 8000, croppedHeight: 4000 })).toBeUndefined();
  });

  it('leaves a panorama without size data alone', () => {
    expect(getPartialPanoramaCenter({ croppedWidth: 4000, croppedHeight: 2000 })).toBeUndefined();
    expect(getPartialPanoramaCenter(undefined)).toBeUndefined();
  });
});
