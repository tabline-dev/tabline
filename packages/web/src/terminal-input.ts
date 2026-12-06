const encoder = new TextEncoder();

export const maxChunkBytes = 8 * 1024;
export const pacedBytesPerSecond = 512 * 1024;

export function splitInput(data: string, maxBytes: number = maxChunkBytes): readonly string[] {
  const chunks: string[] = [];
  let chunk = '';
  let chunkBytes = 0;
  for (const character of data) {
    const characterBytes = encoder.encode(character).length;
    if (chunkBytes + characterBytes > maxBytes) {
      chunks.push(chunk);
      chunk = '';
      chunkBytes = 0;
    }
    chunk += character;
    chunkBytes += characterBytes;
  }
  if (chunk !== '') chunks.push(chunk);
  return chunks;
}

export interface InputPacer {
  readonly push: (data: string) => void;
  readonly stop: () => void;
}

export function createInputPacer(
  send: (chunk: string) => void,
  bytesPerSecond: number = pacedBytesPerSecond,
): InputPacer {
  const queue: string[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const enqueue = (chunk: string) => {
    const last = queue.at(-1);
    if (last !== undefined && encoder.encode(last + chunk).length <= maxChunkBytes) {
      queue[queue.length - 1] = last + chunk;
    } else queue.push(chunk);
  };
  const drain = () => {
    timer = null;
    const chunk = queue.shift();
    if (chunk === undefined) return;
    send(chunk);
    const pauseMs = Math.ceil((encoder.encode(chunk).length / bytesPerSecond) * 1000);
    timer = setTimeout(drain, pauseMs);
  };
  return {
    push: (data) => {
      for (const chunk of splitInput(data)) enqueue(chunk);
      if (timer === null) drain();
    },
    stop: () => {
      queue.length = 0;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

export function isAscii(data: string): boolean {
  for (let index = 0; index < data.length; index += 1) {
    if (data.charCodeAt(index) > 127) return false;
  }
  return true;
}
