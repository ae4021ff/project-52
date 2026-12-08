// Minimal multipart/form-data parser (for photo uploads). Zero deps.
// Returns { fields: {name: value}, files: {name: {filename, type, data: Buffer}} }
export async function readMultipart(req, { maxBytes = 15 * 1024 * 1024 } = {}) {
  const ct = req.headers['content-type'] || '';
  const bm = /boundary=(?:"([^"]+)"|([^;]+))/.exec(ct);
  if (!bm) throw new Error('Not multipart: expected a multipart/form-data upload');
  const boundary = Buffer.from('--' + (bm[1] || bm[2]).trim());

  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > maxBytes) throw new Error('Upload too large'); chunks.push(c); }
  const body = Buffer.concat(chunks);

  const fields = {}, files = {};
  let pos = body.indexOf(boundary);
  if (pos < 0) throw new Error('Malformed multipart body');
  while (pos >= 0) {
    pos += boundary.length;
    if (body.slice(pos, pos + 2).toString() === '--') break;      // final boundary
    pos += 2;                                                       // CRLF
    const hdrEnd = body.indexOf('\r\n\r\n', pos);
    if (hdrEnd < 0) break;
    const headers = body.slice(pos, hdrEnd).toString();
    const next = body.indexOf(boundary, hdrEnd + 4);
    const data = body.slice(hdrEnd + 4, next - 2);                  // strip trailing CRLF
    const name = /name="([^"]*)"/.exec(headers)?.[1];
    const filename = /filename="([^"]*)"/.exec(headers)?.[1];
    const type = /Content-Type:\s*([^\r\n]+)/i.exec(headers)?.[1] || 'application/octet-stream';
    if (name) {
      if (filename !== undefined) { if (filename && data.length) files[name] = { filename, type, data }; }
      else fields[name] = data.toString('utf8');
    }
    pos = next;
  }
  return { fields, files };
}
