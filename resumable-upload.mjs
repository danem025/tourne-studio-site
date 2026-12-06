const TUS_VERSION = '1.0.0';
const TUS_CHUNK_BYTES = 6 * 1024 * 1024;
const TUS_RETRY_DELAYS_MS = [500, 1500, 3000, 5000, 8000];

function encodeMetadata(value) {
  const bytes = new TextEncoder().encode(String(value));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function metadataHeader(values) {
  return Object.entries(values)
    .map(([key, value]) => `${key} ${encodeMetadata(value)}`)
    .join(',');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

function uploadKey(path, file) {
  return `tourne-tus-v1:${path}:${file.size}`;
}

function readSavedUpload(storage, key) {
  try {
    const value = storage?.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function saveUpload(storage, key, uploadUrl) {
  try {
    storage?.setItem(key, JSON.stringify({ uploadUrl }));
  } catch {
    // In-memory retries still work if browser storage is unavailable.
  }
}

export function clearResumableUpload(storage, path, file) {
  try {
    storage ||= browserStorage();
    storage?.removeItem(uploadKey(path, file));
  } catch {
    // Nothing else depends on local browser storage.
  }
}

async function readServerOffset(uploadUrl, headers, fetchImpl) {
  const response = await fetchImpl(uploadUrl, {
    method: 'HEAD',
    headers: { ...headers, 'Tus-Resumable': TUS_VERSION },
  });
  if (!response.ok) throw new Error(`TUS resume check failed (${response.status}).`);
  const offset = Number(response.headers.get('Upload-Offset'));
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('TUS server returned an invalid upload offset.');
  }
  return offset;
}

async function createUpload({ endpoint, path, file, headers, fetchImpl }) {
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      ...headers,
      'Tus-Resumable': TUS_VERSION,
      'Upload-Length': String(file.size),
      'Upload-Metadata': metadataHeader({
        bucketName: 'tourne-originals',
        objectName: path,
        contentType: 'application/pdf',
        cacheControl: '3600',
      }),
    },
  });
  if (response.status !== 201) {
    const message = (await response.text().catch(() => '')).slice(0, 240);
    throw new Error(`TUS upload initialization failed (${response.status})${message ? `: ${message}` : ''}.`);
  }
  const location = response.headers.get('Location');
  if (!location) throw new Error('TUS server did not return an upload URL.');
  return new URL(location, endpoint).href;
}

async function patchChunk({ uploadUrl, file, offset, end, headers, fetchImpl }) {
  let lastError;
  for (let attempt = 0; attempt < TUS_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const response = await fetchImpl(uploadUrl, {
        method: 'PATCH',
        headers: {
          ...headers,
          'Tus-Resumable': TUS_VERSION,
          'Upload-Offset': String(offset),
          'Content-Type': 'application/offset+octet-stream',
        },
        body: file.slice(offset, end),
      });
      if (response.status === 204) {
        const nextOffset = Number(response.headers.get('Upload-Offset'));
        if (nextOffset === end) return nextOffset;
        lastError = new Error('TUS server acknowledged an unexpected upload offset.');
      } else if (response.status === 409 || response.status >= 500) {
        lastError = new Error(`TUS chunk upload failed (${response.status}).`);
      } else {
        const detail = (await response.text().catch(() => '')).slice(0, 240);
        throw new Error(`TUS chunk upload failed (${response.status})${detail ? `: ${detail}` : ''}.`);
      }
    } catch (error) {
      if (error instanceof TypeError || /network|fetch/i.test(error?.message || '')) {
        lastError = error;
      } else if (!lastError || !/unexpected upload offset/.test(lastError.message)) {
        throw error;
      }
    }

    // PATCH may have reached Storage even if the browser lost its response.
    // Reconcile the authoritative offset before retrying, so a chunk is never
    // blindly sent twice.
    try {
      const currentOffset = await readServerOffset(uploadUrl, headers, fetchImpl);
      if (currentOffset === end) return currentOffset;
      if (currentOffset !== offset) {
        lastError = new Error('TUS server returned an unexpected upload offset.');
      }
    } catch (error) {
      lastError = error;
    }
    if (attempt < TUS_RETRY_DELAYS_MS.length - 1) {
      await sleep(TUS_RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastError || new Error('TUS upload did not complete.');
}

/**
 * Upload a browser File to Supabase Storage with TUS. Upload URLs are retained
 * in localStorage so selecting the same source file again can resume its offset.
 * The caller owns book/run idempotency and clears the saved URL after enqueue.
 */
export async function uploadResumablePdf({
  file,
  path,
  endpoint,
  accessToken,
  publishableKey,
  onProgress = () => {},
  fetchImpl = fetch,
  storage = browserStorage(),
}) {
  if (!file || !Number.isSafeInteger(file.size) || file.size <= 0) {
    throw new Error('Le PDF est vide ou illisible.');
  }
  const headers = {
    apikey: publishableKey,
    Authorization: `Bearer ${accessToken}`,
  };
  const key = uploadKey(path, file);
  let saved = readSavedUpload(storage, key);
  let uploadUrl = saved?.uploadUrl;
  let offset = 0;
  let resumed = false;

  if (uploadUrl) {
    try {
      offset = await readServerOffset(uploadUrl, headers, fetchImpl);
      resumed = offset > 0;
    } catch {
      uploadUrl = null;
      offset = 0;
    }
  }
  if (!uploadUrl) {
    uploadUrl = await createUpload({ endpoint, path, file, headers, fetchImpl });
    saveUpload(storage, key, uploadUrl);
    offset = 0;
  }

  onProgress(offset, file.size, resumed);
  while (offset < file.size) {
    const end = Math.min(offset + TUS_CHUNK_BYTES, file.size);
    offset = await patchChunk({ uploadUrl, file, offset, end, headers, fetchImpl });
    onProgress(offset, file.size, resumed);
  }
  return { resumed, bytesUploaded: offset, uploadUrl };
}
