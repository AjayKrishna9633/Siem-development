import axios from 'axios';

interface IApiErrorBody {
  message?: string;
  code?: string;
  data?: { field?: string; message?: string }[] | null;
}

export const shouldToast = (err: unknown): boolean => {
  if (axios.isCancel(err) || !axios.isAxiosError<IApiErrorBody>(err)) return false;
  if (err.config?.skipGlobalError) return false;
  if (!err.response) return true;
  const { status, data } = err.response;
  if (status === 403 && data?.code === 'SETUP_REQUIRED') return false;
  return status >= 500 || status === 429 || status === 403;
};

// Several problems share a status, so tell them apart by the code.
export const apiErrorCode = (err: unknown): string | undefined =>
  axios.isAxiosError<IApiErrorBody>(err) ? err.response?.data?.code : undefined;

export const apiErrorMessage = (
  err: unknown,
  fallback: string,
  offline = 'Cannot reach the SIEMple server.',
) => {
  if (axios.isAxiosError<IApiErrorBody>(err)) {
    if (!err.response) return offline;
    const body = err.response.data;
    const fieldMessages = Array.isArray(body?.data)
      ? [...new Set(body.data.map((d) => d.message).filter((m): m is string => !!m))]
      : [];
    if (fieldMessages.length > 0) return fieldMessages.join('. ');
    return body?.message || fallback;
  }
  return err instanceof Error && err.message ? err.message : fallback;
};
