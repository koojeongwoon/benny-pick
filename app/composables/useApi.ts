export const useApi = () => {
  const router = useRouter();

  const refreshToken = async () => {
    try {
      const response = await $fetch<{ access_token: string }>(
        "/api/auth/refresh",
        {
          method: "POST",
        },
      );
      localStorage.setItem("access_token", response.access_token);
      return response.access_token;
    } catch (error_) {
      localStorage.removeItem("access_token");
      localStorage.removeItem("user");
      router.push("/login");
      throw error_;
    }
  };

  const request = async <T>(url: string, options: any = {}) => {
    const accessToken = localStorage.getItem("access_token");

    // Add default headers
    const headers = {
      ...options.headers,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    };

    try {
      return await $fetch<T>(url, { ...options, headers });
    } catch (err: any) {
      if (err.statusCode === 401) {
        // Try to refresh token
        try {
          const newToken = await refreshToken();

          // Retry original request with new token
          const newHeaders = {
            ...options.headers,
            Authorization: `Bearer ${newToken}`,
          };
          return await $fetch<T>(url, { ...options, headers: newHeaders });
        } catch (error_) {
          // Re-throw if refresh itself fails
          throw error_;
        }
      }
      throw err;
    }
  };

  return {
    refreshToken,
    request,
    get: <T>(url: string, options: any = {}) =>
      request<T>(url, { ...options, method: "GET" }),
    post: <T>(url: string, body?: any, options: any = {}) =>
      request<T>(url, { ...options, method: "POST", body }),
    put: <T>(url: string, body?: any, options: any = {}) =>
      request<T>(url, { ...options, method: "PUT", body }),
    delete: <T>(url: string, options: any = {}) =>
      request<T>(url, { ...options, method: "DELETE" }),
  };
};
