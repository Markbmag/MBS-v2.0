import axios from 'axios';
export const http = axios.create({ headers: { 'Accept-Language': 'ru' } });
export function apiErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.error ?? error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
  }
  return 'Не удалось выполнить запрос к сервису MBS';
}
