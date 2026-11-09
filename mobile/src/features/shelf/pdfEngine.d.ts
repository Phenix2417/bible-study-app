// Types for pdfEngine.js (plain JavaScript, shared with the phone's WebView).
export type PdfEngineMsg = { type: string; [k: string]: any };
/** A note as the page view draws it (chapter: the page, from 0; start/end.verse: the words' places on it). */
export type PdfMark = { id: string; chapter: number; start: { verse: number }; end: { verse: number }; color: string; body?: string; createdAt?: number; name?: string };
export type PdfEngine = {
  ready: Promise<void>;
  pages: number;
  setNotes(mine: PdfMark[], friends: PdfMark[]): void;
  clearSel(): void;
  readonly selecting: boolean;
  goTo(n: number): void;
  goToLabel(text: string): void;
  turn(dir: number): void;
  labelOf(n: number): string | null;
  readonly trim: boolean;
  setTrim(on: boolean): void;
  readonly showText: boolean;
  setShowText(on: boolean): void;
  showBars(on: boolean): void;
  destroy(): void;
};
export function createPdfEngine(o: { root: HTMLElement; lib: any; doc: any; start?: number; post: (m: PdfEngineMsg) => void; opts?: { trim?: boolean; flows?: Record<string, string>; tr?: (s: string) => string } }): PdfEngine;
export function pdfEngineCss(c: { surface: string; primary: string; onPrimary: string; card: string; handle: string }): string;
export function pdfInfoOf(doc: any): Promise<any>;
export function pdfPageJpeg(doc: any, n?: number, width?: number): Promise<string>;
export function pdfPicturesOf(lib: any, doc: any, pages?: number, max?: number): Promise<{ page: number; uri: string }[]>;
export function wordsCover(heading: string, text: string): string;
