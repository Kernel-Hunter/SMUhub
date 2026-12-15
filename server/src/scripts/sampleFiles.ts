/**
 * scripts/sampleFiles.ts: builds tiny but real PDF, PNG and Office (ZIP) files in memory, without any library.
 *
 * Who uses it: scripts/seed.ts creates the demo library files with it, and the tests use it to build valid and
 * invalid uploads. The files must be real because lib/files.ts checks the actual bytes (magic numbers and ZIP
 * structure), not just the file name. Nothing here runs during a normal API request.
 */
// crc32: checksum that PNG chunks and ZIP entries require. deflateSync: zlib compression used by PNG image data.
import { crc32, deflateSync } from 'node:zlib'

/**
 * Small but valid files, built in code: demo resources for the seed and fixtures for the tests.
 * Output is deterministic (same input, same bytes), so the seed can match them by hash.
 */

/** A one-page PDF showing `lines`, padded with a comment block to at least `minBytes` (the library refuses files under 10 KB). */
export function makePdf(lines: string[], minBytes = 12 * 1024) {
  // Keep only printable ASCII (others become "?") and escape \ ( ), which have a special meaning inside PDF strings.
  const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&')
  // PDF drawing commands: BT/ET begin and end text, Tf sets font and size (18 for the first line, 12 after),
  // Td moves to a position (each line 26 points lower), Tj draws the string.
  const text = lines.map((l, i) => `BT /F1 ${i ? 12 : 18} Tf 72 ${720 - i * 26} Td (${esc(l)}) Tj ET`).join('\n')
  // The five PDF objects: document catalog, page list, the page (US Letter size, 612x792 points), the font, and the page content.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ]
  // Every PDF starts with this header (the magic bytes lib/files.ts looks for).
  let out = '%PDF-1.4\n'
  // Lines starting with "%" are PDF comments: add them until the file is big enough to pass the 10 KB minimum.
  for (let i = 0; out.length < minBytes; i++) out += `% SMUhub demo file, padding line ${String(i).padStart(4, '0')}: ${'-'.repeat(40)}\n`
  // Write each object and remember the byte position where it starts (a PDF reader needs these positions).
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at })
  // Position of the cross-reference table.
  const xref = out.length
  // The xref table: one fixed 20-byte line per object with its position, after the special free entry 0.
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  // Trailer: object count, root object, where the xref table starts, and the end-of-file marker.
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  // latin1 turns each character into exactly one byte, so the offsets computed above stay correct.
  return Buffer.from(out, 'latin1')
}

/** One PNG chunk: 4-byte length, 4-letter type, the data, then a CRC32 checksum of type + data. */
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4), crc = Buffer.alloc(4)
  // Lengths in PNG are big-endian 32-bit numbers.
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** A striped RGB PNG in the colour `rgb`, with a text chunk that brings it to at least `minBytes`. */
export function makePng(rgb: [number, number, number], note: string, minBytes = 12 * 1024) {
  // Image size in pixels.
  const w = 240, h = 160
  // Raw pixels: each row is one filter byte (0 = no filter) followed by 3 bytes (R, G, B) per pixel.
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    // Every 20 rows switch between full colour and 80% brightness, which draws stripes.
    const shade = Math.floor(y / 20) % 2 ? 1 : 0.8
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.round(rgb[c] * shade)
  }
  // IHDR (image header): width, height, bit depth, colour type. The last 3 bytes stay 0 (default methods).
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2 // 8-bit RGB
  // IDAT holds the zlib-compressed pixel data.
  const idat = chunk('IDAT', deflateSync(raw))
  // The 8-byte PNG signature (the magic bytes lib/files.ts checks).
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const base = 8 + 25 + idat.length + 12 + 12 + 8 // signature, IHDR, IDAT, IEND, tEXt overhead, keyword
  // Repeat the note in a text chunk until the file reaches minBytes (stripes compress very well, so the image alone is small).
  let text = note
  while (base + text.length < minBytes) text += ` ${note}`
  // Final file: signature, IHDR, tEXt ("Comment" keyword, a zero byte, then the text), IDAT, and the empty IEND chunk.
  return Buffer.concat([head, chunk('IHDR', ihdr), chunk('tEXt', Buffer.from(`Comment\0${text}`, 'latin1')), idat, chunk('IEND', Buffer.alloc(0))])
}

/** A ZIP archive (stored, no compression) of the given entries. Enough to build .docx/.pptx/.xlsx test files. */
export function makeZip(entries: { name: string; data: Buffer | string }[]) {
  // A ZIP has a local header + data per entry, then a central directory listing every entry, then an end record.
  const locals: Buffer[] = [], centrals: Buffer[] = []
  // Byte position of the current entry's local header.
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'), data = Buffer.from(e.data)
    const crc = crc32(data)
    // Local file header (30 bytes): signature "PK\x03\x04", version 2.0, CRC, sizes (equal, as nothing is compressed), name length.
    // Fields left at 0 mean: no flags, method 0 (stored), no date, no extra field.
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26)
    // Central directory header (46 bytes): same information plus where the local header is (offset at byte 42).
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42)
    locals.push(local, name, data); centrals.push(central, name)
    // Move past this entry.
    offset += 30 + name.length + data.length
  }
  const cd = Buffer.concat(centrals)
  // End of central directory record (22 bytes): entry counts, directory size, and where the directory starts.
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

/** The skeleton of an Office file: `dir` is word/, ppt/ or xl/. Padded past 10 KB. */
export function makeOffice(dir: 'word/' | 'ppt/' | 'xl/', note: string, extra: { name: string; data: string }[] = []) {
  // The main part of each Office format.
  const main = { 'word/': 'document.xml', 'ppt/': 'presentation.xml', 'xl/': 'workbook.xml' }[dir]
  return makeZip([
    // Every Office file has [Content_Types].xml at its root; lib/files.ts checks for it.
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    // The main part, padded with an XML comment of 12 KB of dots to pass the 10 KB minimum.
    { name: `${dir}${main}`, data: `<?xml version="1.0" encoding="UTF-8"?><root><!-- ${note} ${'.'.repeat(12 * 1024)} --></root>` },
    // Extra entries chosen by the caller (tests use this to add a macro file and check it is refused).
    ...extra,
  ])
}
