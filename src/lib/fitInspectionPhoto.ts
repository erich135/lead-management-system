const MAX_EDGE = 1600;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const READ_ERROR = 'Could not read this photo. Choose a valid JPEG, PNG or WebP image.';
const ENCODE_ERROR = 'Cannot prepare this photo for upload. Try a smaller image.';

/** Prepare a new Office attachment. The selected file and previously stored evidence stay intact. */
export async function fitInspectionPhoto(file: File): Promise<File> {
  if (!file.size || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error(READ_ERROR);
  }

  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(READ_ERROR);
  }

  const canvas = document.createElement('canvas');
  try {
    if (!image.width || !image.height) throw new Error(READ_ERROR);
    const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(ENCODE_ERROR);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!jpeg?.size || jpeg.type !== 'image/jpeg' || jpeg.size > MAX_UPLOAD_BYTES) {
      throw new Error(ENCODE_ERROR);
    }
    return new File([jpeg], 'inspection.jpg', { type: jpeg.type });
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}
