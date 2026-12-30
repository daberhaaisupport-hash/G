import type { NextFunction, Request, Response } from 'express';
import zlib from 'zlib';

const COMPRESSIBLE_CONTENT_TYPE =
  /^(text\/(?!event-stream)|application\/(javascript|x-javascript|json|xml|xhtml\+xml|manifest\+json)|image\/svg\+xml)/i;

/**
 * Lightweight zero-dependency HTTP compression middleware (Brotli + Gzip).
 * Strictly skips SSE (text/event-stream), already-compressed payloads, HEAD/204/304,
 * and binary files (images/WebP/APK/video).
 */
export function createCompressionMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'HEAD' || req.headers.range) {
      next();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const encoding: 'br' | 'gzip' | null = /\bbr\b/i.test(acceptEncoding)
      ? 'br'
      : /\bgzip\b/i.test(acceptEncoding)
        ? 'gzip'
        : null;

    if (!encoding) {
      next();
      return;
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    let compressor: zlib.BrotliCompress | zlib.Gzip | null = null;
    let decided = false;

    const shouldCompress = (firstChunkSize?: number): boolean => {
      if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) return false;
      if (res.getHeader('Content-Encoding')) return false;
      const contentType = String(res.getHeader('Content-Type') || '');
      if (!COMPRESSIBLE_CONTENT_TYPE.test(contentType)) return false;
      const contentLength = Number(res.getHeader('Content-Length') || 0);
      if (contentLength > 0 && contentLength < 1024) return false;
      if (contentLength === 0 && typeof firstChunkSize === 'number' && firstChunkSize < 1024) {
        return false;
      }
      return true;
    };

    const ensureDecided = (chunkSize?: number): void => {
      if (decided) return;
      decided = true;
      if (!shouldCompress(chunkSize)) return;

      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);
      res.vary('Accept-Encoding');

      compressor =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
              },
            })
          : zlib.createGzip({ level: 6 });

      compressor.on('data', (compressedChunk: Buffer) => {
        origWrite(compressedChunk);
      });
      compressor.on('drain', () => {
        res.emit('drain');
      });
      compressor.on('end', () => {
        if (!res.writableEnded) {
          origEnd();
        }
      });
      compressor.on('error', () => {
        if (!res.writableEnded) {
          origEnd();
        }
      });
      res.on('close', () => {
        if (compressor && !compressor.destroyed) {
          compressor.destroy();
        }
      });
    };

    res.write = ((chunk: unknown, encodingOrCb?: unknown, cb?: unknown): boolean => {
      const size =
        typeof chunk === 'string'
          ? Buffer.byteLength(chunk)
          : Buffer.isBuffer(chunk)
            ? chunk.length
            : undefined;
      ensureDecided(size && size < 1024 ? undefined : size);
      if (compressor) {
        if (typeof encodingOrCb === 'function') {
          return compressor.write(chunk as Buffer, encodingOrCb as (err?: Error | null) => void);
        }
        if (typeof encodingOrCb === 'string') {
          return compressor.write(
            chunk as string,
            encodingOrCb as BufferEncoding,
            cb as (err?: Error | null) => void
          );
        }
        return compressor.write(chunk as Buffer);
      }
      if (typeof encodingOrCb === 'function') {
        return origWrite(chunk as Buffer, encodingOrCb as (err?: Error | null) => void);
      }
      if (typeof encodingOrCb === 'string') {
        return origWrite(
          chunk as string,
          encodingOrCb as BufferEncoding,
          cb as (err?: Error | null) => void
        );
      }
      return origWrite(chunk as Buffer);
    }) as Response['write'];

    res.end = ((chunk?: unknown, encodingOrCb?: unknown, cb?: unknown): Response => {
      const size =
        typeof chunk === 'string'
          ? Buffer.byteLength(chunk)
          : Buffer.isBuffer(chunk)
            ? chunk.length
            : 0;
      ensureDecided(size);
      if (compressor) {
        if (chunk !== undefined && typeof chunk !== 'function') {
          if (typeof encodingOrCb === 'function') {
            compressor.end(chunk as Buffer, encodingOrCb as () => void);
          } else if (typeof encodingOrCb === 'string') {
            compressor.end(chunk as string, encodingOrCb as BufferEncoding, cb as () => void);
          } else {
            compressor.end(chunk as Buffer);
          }
        } else {
          compressor.end(typeof chunk === 'function' ? (chunk as () => void) : undefined);
        }
        return res;
      }
      if (chunk !== undefined && typeof chunk !== 'function') {
        if (typeof encodingOrCb === 'function') {
          return origEnd(chunk as Buffer, encodingOrCb as () => void) as unknown as Response;
        }
        if (typeof encodingOrCb === 'string') {
          return origEnd(
            chunk as string,
            encodingOrCb as BufferEncoding,
            cb as () => void
          ) as unknown as Response;
        }
        return origEnd(chunk as Buffer) as unknown as Response;
      }
      return origEnd(typeof chunk === 'function' ? (chunk as () => void) : undefined) as unknown as Response;
    }) as Response['end'];

    next();
  };
}
