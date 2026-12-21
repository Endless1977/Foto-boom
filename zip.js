// Kleine zip-schrijver en -lezer, zodat het archief zonder externe bibliotheek werkt.
// Foto's zijn al gecomprimeerd en gaan er ongewijzigd in.
const Zip = (() => {
  const tabel = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = tabel[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };

  async function maak(bestanden) { // [{naam, blob}]
    const delen = [], index = []; let plek = 0;
    for (const { naam, blob } of bestanden) {
      const n = new TextEncoder().encode(naam), som = crc(new Uint8Array(await blob.arrayBuffer()));
      const kop = new DataView(new ArrayBuffer(30));
      kop.setUint32(0, 0x04034b50, true); kop.setUint16(4, 20, true); kop.setUint16(6, 0x800, true); kop.setUint16(12, 33, true);
      kop.setUint32(14, som, true); kop.setUint32(18, blob.size, true); kop.setUint32(22, blob.size, true); kop.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 33, true);
      c.setUint32(16, som, true); c.setUint32(20, blob.size, true); c.setUint32(24, blob.size, true); c.setUint16(28, n.length, true); c.setUint32(42, plek, true);
      delen.push(kop.buffer, n, blob); index.push(c.buffer, n); plek += 30 + n.length + blob.size;
    }
    if (plek > 0xffffffff || bestanden.length > 65535) throw new Error('Het archief is groter dan 4 GB. Verdeel de foto\'s over meer archieven.');
    const lengte = index.reduce((s, d) => s + d.byteLength, 0), eind = new DataView(new ArrayBuffer(22));
    eind.setUint32(0, 0x06054b50, true); eind.setUint16(8, bestanden.length, true); eind.setUint16(10, bestanden.length, true);
    eind.setUint32(12, lengte, true); eind.setUint32(16, plek, true);
    return new Blob([...delen, ...index, eind.buffer], { type: 'application/zip' });
  }

  async function lees(blob) { // Map naam -> Blob
    const staart = Math.max(0, blob.size - 65558), s = new DataView(await blob.slice(staart).arrayBuffer());
    let e = s.byteLength - 22; while (e >= 0 && s.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Dit is geen geldig zipbestand.');
    const aantal = s.getUint16(e + 10, true), begin = s.getUint32(e + 16, true);
    const d = new DataView(await blob.slice(begin, begin + s.getUint32(e + 12, true)).arrayBuffer()), uit = new Map(); let p = 0;
    for (let i = 0; i < aantal; i++) {
      const wijze = d.getUint16(p + 10, true), groot = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), plek = d.getUint32(p + 42, true);
      const naam = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nl));
      const kop = new DataView(await blob.slice(plek, plek + 30).arrayBuffer());
      const start = plek + 30 + kop.getUint16(26, true) + kop.getUint16(28, true); let deel = blob.slice(start, start + groot);
      if (wijze === 8) deel = await new Response(deel.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      uit.set(naam, deel); p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return uit;
  }
  return { maak, lees };
})();
