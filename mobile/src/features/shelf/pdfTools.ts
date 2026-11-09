// PDFs on phones: pages are drawn by PDF.js inside a WebView (see PdfView.tsx), so the app itself can't read a PDF's
// pages or details; these give what the browser's version (pdfTools.web.ts) gives, as far as a phone can.
import type { PdfInfo } from './pdfTools.web';

export type { PdfInfo };
export async function pdfDetails(_server: string, _bytes: Uint8Array): Promise<{ cover: Uint8Array | null; date: string }> {
  return { cover: null, date: '' };
}
export async function shelfPdfInfo(_server: string, _id: string): Promise<PdfInfo | null> {
  return null;
}
export async function shelfPdfPages(_server: string, _id: string, _count = 8): Promise<{ label: number; jpeg: Uint8Array }[]> {
  return [];
}
export const PDF_IN_APP = false;
