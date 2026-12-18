const sessionPhotoSide = 64;

function decodedImage(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file).catch(() => {
    throw new Error('The file is not an image this browser can read');
  });
}

export async function squareSessionPhoto(file: Blob): Promise<Blob> {
  const image = await decodedImage(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = sessionPhotoSide;
  canvas.height = sessionPhotoSide;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('This browser cannot draw the photo');
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    sessionPhotoSide,
    sessionPhotoSide,
  );
  image.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((square) => {
      if (square === null) reject(new Error('This browser cannot save the photo'));
      else resolve(square);
    }, 'image/png');
  });
}
