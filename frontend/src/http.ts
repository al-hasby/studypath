export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    credentials: "same-origin",
    headers: { ...options.headers },
  }).catch((error) => {
    if (options.signal?.aborted) throw error;
    throw new Error(
      "Koneksi terputus. Data formulir tetap tersedia; coba simpan kembali.",
    );
  });
  if (!response.ok) {
    const data = await response
      .json()
      .catch(() => ({ error: "Server tidak dapat dihubungi." }));
    throw new ApiError(
      data.error || "Permintaan gagal.",
      response.status,
      data.issues,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
