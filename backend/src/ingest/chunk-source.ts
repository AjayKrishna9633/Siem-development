import { createReadStream } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';

export const CHUNK_BYTES = 1024 * 1024;

// Reads one alerts file from a byte offset. Offsets always count bytes of the uncompressed file,
// so a checkpoint taken on the plain file still holds once Wazuh has gzipped it.
export interface IChunkSource {
  readonly path: string;
  readonly ino: number;
  // The next bytes, or null when there are none right now (a plain file may still grow).
  read(): Promise<Buffer | null>;
  // True once a .gz is fully read: it can't grow.
  readonly finished: boolean;
  close(): Promise<void>;
}

// A plain file, read with an open handle. The handle keeps working after Wazuh renames or removes
// the file, so a rotated file can still be read to its end.
export class PlainFileSource implements IChunkSource {
  readonly finished = false;
  private constructor(
    readonly path: string,
    readonly ino: number,
    private readonly _handle: FileHandle,
    private _position: number,
  ) {}

  static async open(path: string, offset: number): Promise<PlainFileSource> {
    const handle = await open(path, 'r');
    const { ino } = await handle.stat();
    return new PlainFileSource(path, ino, handle, offset);
  }

  async size(): Promise<number> {
    return (await this._handle.stat()).size;
  }

  async read(): Promise<Buffer | null> {
    const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
    const { bytesRead } = await this._handle.read(buffer, 0, CHUNK_BYTES, this._position);
    if (bytesRead === 0) return null;
    this._position += bytesRead;
    return buffer.subarray(0, bytesRead);
  }

  async close(): Promise<void> {
    await this._handle.close();
  }
}

// A finished, gzipped file, streamed so a large day never sits in memory whole.
export class GzipFileSource implements IChunkSource {
  readonly ino = 0;
  finished = false;
  private readonly _chunks: AsyncIterator<Buffer>;
  private _toSkip: number;
  private readonly _stream: ReturnType<typeof createReadStream>;

  constructor(
    readonly path: string,
    offset: number,
  ) {
    this._stream = createReadStream(path);
    this._chunks = this._stream
      .pipe(createGunzip())
      [Symbol.asyncIterator]() as AsyncIterator<Buffer>;
    this._toSkip = offset;
  }

  async read(): Promise<Buffer | null> {
    for (;;) {
      const next = await this._chunks.next();
      if (next.done) {
        this.finished = true;
        return null;
      }
      let chunk = next.value;
      if (this._toSkip > 0) {
        if (chunk.length <= this._toSkip) {
          this._toSkip -= chunk.length;
          continue;
        }
        chunk = chunk.subarray(this._toSkip);
        this._toSkip = 0;
      }
      return chunk;
    }
  }

  async close(): Promise<void> {
    this._stream.destroy();
    await this._chunks.return?.();
  }
}
