function resolveApiUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();

  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    const isLocalClient =
      hostname === "localhost" || hostname === "127.0.0.1";

    if (!configured) {
      return `${protocol}//${hostname}:3001`;
    }

    try {
      const parsed = new URL(configured);
      const isConfiguredLocal =
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";

      // Quando acessado por outro dispositivo na rede local (ex.: http://192.168.x.x:3000),
      // aponta a API para o mesmo host na porta do backend em vez de "localhost".
      if (!isLocalClient && isConfiguredLocal) {
        const port = parsed.port || "3001";
        return `${protocol}//${hostname}:${port}`;
      }
    } catch {
      return configured;
    }

    return configured;
  }

  return configured || "http://localhost:3001";
}

export const apiUrl = resolveApiUrl();
