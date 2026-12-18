"""Prüft die ZIP64-Grenzen des gebündelten Export-Writers mit Pythons ZIP-Leser."""

from io import SEEK_CUR, SEEK_END, SEEK_SET, RawIOBase
from pathlib import Path
from struct import unpack_from
from subprocess import run
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
GENERATE = """
import fs from 'node:fs';
import { Writable } from 'node:stream';
import { ZipWriter } from './src/lib/backup/generated/vendor.js';

const [target, count, offset] = process.argv.slice(2);
const sink = Writable.toWeb(fs.createWriteStream(target));
const zip = new ZipWriter(sink, { level: 0, useWebWorkers: false, bufferedWrite: false, offset: Number(offset) });
for (let index = 0; index < Number(count) - 1; index++) {
    await zip.add(index + '/', undefined, { directory: true });
}
const sample = new Blob(['Schacht']);
await zip.add('Schacht.txt', sample.stream(), { uncompressedSize: sample.size });
await zip.close();
"""


class ArchiveWithPrefix(RawIOBase):
    """Stellt dem ZIP-Leser vor den Archivbytes einen virtuellen Nullbereich bereit."""

    def __init__(self, raw, prefix):
        super().__init__()
        self.raw = raw
        self.prefix = prefix
        self.size = prefix + len(raw)
        self.position = 0

    def seekable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=SEEK_SET):
        start = {SEEK_SET: 0, SEEK_CUR: self.position, SEEK_END: self.size}[whence]
        self.position = max(0, start + offset)
        return self.position

    def read(self, size=-1):
        start = self.position
        end = self.size if size < 0 else min(self.size, start + size)
        if end <= start:
            return b""
        self.position = end
        padding = max(0, min(end, self.prefix) - start)
        return bytes(padding) + self.raw[max(0, start - self.prefix):max(0, end - self.prefix)]


def check(directory, count, offset):
    archive = Path(directory) / "grenztest.zip"
    run(
        ["node", "--input-type=module", "-", str(archive), str(count), str(offset)],
        cwd=ROOT, input=GENERATE, text=True, check=True,
    )
    raw = archive.read_bytes()
    central = raw.index(b"PK\x01\x02")
    zip64_end = raw.rfind(b"PK\x06\x06")
    if zip64_end >= 0:
        stored_offset = unpack_from("<Q", raw, zip64_end + 48)[0]
    else:
        end = raw.rindex(b"PK\x05\x06")
        stored_offset = unpack_from("<I", raw, end + 16)[0]
    assert stored_offset == offset + central
    with ZipFile(ArchiveWithPrefix(raw, offset)) as opened:
        assert len(opened.infolist()) == count
        assert opened.read("Schacht.txt") == b"Schacht"
        if count > 1:
            assert opened.getinfo(f"{count - 2}/").is_dir()
    print(f"Anzahl {count}, Startoffset {offset} Byte, Zentralverzeichnis korrekt", flush=True)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="schacht-zip64-") as directory:
        for entries in (65_535, 65_536):
            check(directory, entries, 0)
        for prefix in (2**32 - 4096, 2**32 + 1):
            check(directory, 1, prefix)
