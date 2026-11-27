export function authorName(author: string): string {
  return author === 'user' ? 'You' : `Session ${author.slice(0, 8)}`;
}
