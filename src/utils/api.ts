export interface SafeJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage: string;
}

export async function parseJsonSafe<T = Record<string, unknown>>(
  resp: Response,
  fallbackError = 'Сервер временно недоступен'
): Promise<SafeJsonResult<T>> {
  let raw = '';
  try {
    raw = await resp.text();
  } catch {
    return { ok: false, status: resp.status, data: null, errorMessage: fallbackError };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: resp.ok,
      status: resp.status,
      data: null,
      errorMessage: resp.ok ? '' : fallbackError,
    };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as T & { error?: string };
      const errMsg =
        typeof (parsed as { error?: unknown })?.error === 'string'
          ? String((parsed as { error: string }).error)
          : fallbackError;
      return {
        ok: resp.ok,
        status: resp.status,
        data: parsed,
        errorMessage: resp.ok ? '' : errMsg,
      };
    } catch {
      // Fall through to non-JSON error handling
    }
  }

  if (resp.status === 404) {
    return {
      ok: false,
      status: 404,
      data: null,
      errorMessage: 'API маршрут не найден (404). Обновите деплой на Vercel.',
    };
  }

  if (resp.status >= 500) {
    return {
      ok: false,
      status: resp.status,
      data: null,
      errorMessage: 'Сервер обрабатывает запрос дольше обычного. Попробуйте ещё раз.',
    };
  }

  return {
    ok: false,
    status: resp.status,
    data: null,
    errorMessage: fallbackError,
  };
}

export async function compressImageFileToDataUrl(
  file: File,
  maxSide = 720,
  quality = 0.84
): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Некорректный формат изображения'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width || maxSide, img.height || maxSide));
        const width = Math.max(1, Math.round((img.width || maxSide) * scale));
        const height = Math.max(1, Math.round((img.height || maxSide) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL('image/webp', quality);
        resolve(webp.startsWith('data:image/') ? webp : canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
