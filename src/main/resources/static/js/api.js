// 기존 localStorage 키와 JWT 요청 DTO를 유지합니다.
export const apiBase = localStorage.getItem("apiBase") || "";
export const storage = {};
for (const [property, key] of Object.entries({token:"accessToken",refreshToken:"refreshToken",username:"username",role:"role"})) {
  Object.defineProperty(storage, property, {
    get: () => localStorage.getItem(key) || "",
    set: value => value ? localStorage.setItem(key, value) : localStorage.removeItem(key)
  });
}

export class ApiError extends Error {
  constructor(message, status = 0, code = "") {
    super(message); this.status = status; this.code = code;
  }
}

let refreshRequest = null;
let authGeneration = 0;
export function clearTokens() {
  authGeneration += 1;
  storage.token = ""; storage.refreshToken = ""; storage.username = ""; storage.role = "";
}

export async function refreshTokens() {
  if (!storage.refreshToken) throw new ApiError("다시 로그인해 주세요.", 401);
  if (!refreshRequest) {
    const generation = authGeneration;
    refreshRequest = request("/public/tokenRenew", {
      method: "POST", auth: false, body: {token: storage.refreshToken}
    }).then(result => {
      if (generation !== authGeneration) throw new ApiError("로그인 상태가 변경되었습니다.", 401);
      storage.token = result.token; storage.refreshToken = result.refreshToken;
      return result;
    }).finally(() => { refreshRequest = null; });
  }
  return refreshRequest;
}

export async function request(path, options = {}, retried = false) {
  const generation = authGeneration;
  const headers = {Accept: "application/json", ...options.headers};
  if (storage.token && options.auth !== false) headers.Authorization = `Bearer ${storage.token}`;
  const multipart = options.body instanceof FormData;
  if (multipart) {
    for (const key of Object.keys(headers)) if (key.toLowerCase() === "content-type") delete headers[key];
  } else if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method: options.method || "GET", headers,
      body: options.body === undefined ? undefined : multipart ? options.body : JSON.stringify(options.body),
      signal: AbortSignal.timeout(25000)
    });
  } catch (error) {
    throw new ApiError(error.name === "TimeoutError" ? "서버 응답이 지연되고 있습니다. 처리 결과를 확인한 후 다시 시도해 주세요." : "서버에 연결할 수 없습니다. 연결 상태를 확인해 주세요.");
  }
  const payload = await response.json().catch(() => null);
  if (options.auth !== false && generation !== authGeneration) {
    throw new ApiError("로그인 상태가 변경되었습니다. 다시 조회해 주세요.", 401);
  }
  if (response.status === 401 && options.auth !== false && !retried && storage.refreshToken) {
    if (storage.token && headers.Authorization !== `Bearer ${storage.token}`) return request(path, options, true);
    try { await refreshTokens(); }
    catch (error) {
      if (error.status) { clearTokens(); window.dispatchEvent(new Event("auth-expired")); }
      throw error;
    }
    return request(path, options, true);
  }
  if (response.status === 401 && options.auth !== false) {
    clearTokens(); window.dispatchEvent(new Event("auth-expired"));
  }
  if (!response.ok || payload?.success === false) {
    const message = payload?.message || ({401:"로그인이 필요합니다.",403:"접근 권한이 없습니다.",404:"요청한 데이터를 찾을 수 없습니다."}[response.status]) || `요청에 실패했습니다. (${response.status})`;
    throw new ApiError(message, response.status, payload?.error);
  }
  if (response.status === 204) return null;
  if (!payload) throw new ApiError("서버 응답 형식을 확인할 수 없습니다.", response.status);
  return Object.hasOwn(payload, "data") ? payload.data : payload;
}
