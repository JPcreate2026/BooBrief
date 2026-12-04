/** Whisper writes the product name as two words. Fix only that known misspelling. */
export function fixBrandName(text: string): string {
  return text.replace(/\bboo[\s-]+brief(?=\b)/gi, 'BooBrief');
}
