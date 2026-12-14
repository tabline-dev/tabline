import { sanitizedDocumentFragment } from './document-html.ts';

export interface DocxPreview {
  readonly fragment: DocumentFragment;
  readonly imageUrls: readonly string[];
}

export async function docxPreviewOf(file: Blob): Promise<DocxPreview> {
  const { default: mammoth } = await import('mammoth');
  const imageUrls: string[] = [];
  const convertImage = mammoth.images.imgElement(async (image) => {
    const bytes = await image.readAsArrayBuffer();
    const url = URL.createObjectURL(new Blob([bytes], { type: image.contentType }));
    imageUrls.push(url);
    return { src: url };
  });
  try {
    const { value } = await mammoth.convertToHtml(
      { arrayBuffer: await file.arrayBuffer() },
      { convertImage, externalFileAccess: false },
    );
    return { fragment: sanitizedDocumentFragment(value), imageUrls };
  } catch (error) {
    for (const url of imageUrls) URL.revokeObjectURL(url);
    throw error;
  }
}
