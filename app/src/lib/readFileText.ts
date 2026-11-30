import { unzipSync, strFromU8 } from 'fflate';

// Reads text from a picked file. Word (.docx) files are zip archives: the text is in word/document.xml.
export async function readFileText(uri: string, name: string, file?: File): Promise<string> {
  const buf = file ? await file.arrayBuffer() : await (await fetch(uri)).arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (/\.docx$/i.test(name)) return docxText(bytes);
  if (/\.(xlsx?|pdf|doc|pptx?)$/i.test(name)) throw new Error('This file type is not supported. Save it as CSV (spreadsheets) or Word .docx / .txt, then try again.');
  return new TextDecoder('utf-8').decode(bytes);
}

export function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('This does not look like a Word .docx file.');
  return strFromU8(xml)
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
