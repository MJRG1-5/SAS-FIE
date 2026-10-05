(() => {
  "use strict";

  /*
   * Autenticación real de SAS-FIE.
   * - Los usuarios se validan contra MariaDB mediante la API PHP local.
   * - La contraseña nunca se guarda en el navegador.
   * - La sesión del servidor viaja únicamente en una cookie HttpOnly/SameSite.
   * - localStorage conserva solo metadatos no sensibles para sincronizar la UI.
   */
  const AUTH_MODE = "api";

  const SESSION_KEY = "sasfie.auth.session.v2";
  const CHANNEL_NAME = "sasfie-auth";
  const INACTIVITY_MS = 30 * 60 * 1000;
  const ACTIVITY_WRITE_THROTTLE_MS = 5000;
  const SERVER_REFRESH_THROTTLE_MS = 5 * 60 * 1000;
  const EXPIRATION_CHECK_MS = 15000;

  const API_ENDPOINTS = Object.freeze({
    validateUser: "/api/auth/validate-user.php",
    login: "/api/auth/login.php",
    refresh: "/api/auth/refresh.php",
    logout: "/api/auth/logout.php",
    me: "/api/auth/me.php",
  });

  let session = null;
  let lastActivityWrite = 0;
  let lastServerRefresh = 0;
  let expirationTimer = null;
  let channel = null;

  function normalizeUser(user) {
    if (!user || typeof user !== "object") return null;

    const username = String(user.username || "").trim();
    if (!username) return null;

    return {
      id: String(user.id || username),
      username,
      displayName: String(user.displayName || user.name || username).trim() || username,
      email: String(user.email || "").trim(),
    };
  }

  async function parseApiResponse(response, fallbackMessage) {
    let data = null;

    try {
      data = await response.json();
    } catch {
      // Mantiene un mensaje controlado si Apache/PHP devuelve HTML por error.
    }

    if (!response.ok) {
      const error = new Error(data?.error || fallbackMessage);
      error.status = response.status;
      throw error;
    }

    return data || {};
  }

  function isExpired(candidate = session) {
    if (!candidate) return true;
    return Date.now() - candidate.lastActivityAt >= INACTIVITY_MS;
  }

  function persistUiSession() {
    if (session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  }

  function emitSessionChanged(reason = null) {
    window.dispatchEvent(
      new CustomEvent("sasfie:auth-changed", {
        detail: { session, reason },
      })
    );
  }

  function writeSession(nextSession, broadcast = true) {
    session = nextSession;
    persistUiSession();

    if (broadcast && channel) {
      channel.postMessage({
        type: session ? "session" : "logout",
        at: Date.now(),
      });
    }

    emitSessionChanged();
  }

  function buildSession(user, accessExpiresAt = null, createdAt = Date.now()) {
    const normalized = normalizeUser(user);
    if (!normalized) return null;

    const now = Date.now();
    return {
      user: normalized,
      createdAt,
      lastActivityAt: now,
      mode: "api",
      accessExpiresAt: Number(accessExpiresAt) || null,
    };
  }

  function getSession() {
    if (session && isExpired(session)) {
      void logout("inactivity");
      return null;
    }

    return session;
  }

  function getUser() {
    return getSession()?.user || null;
  }

  function isAuthenticated() {
    return Boolean(getSession());
  }

  async function validateUser(username) {
    const cleanUsername = String(username || "").trim();

    if (!cleanUsername) {
      throw new Error("Ingresa tu nombre de usuario.");
    }

    const response = await fetch(API_ENDPOINTS.validateUser, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: cleanUsername }),
    });

    const data = await parseApiResponse(response, "No fue posible validar el usuario.");
    const user = normalizeUser(data.user);

    if (!user) {
      throw new Error("La respuesta de validación no contiene un usuario válido.");
    }

    return user;
  }

  async function login(username, password) {
    const cleanUsername = String(username || "").trim();
    const cleanPassword = String(password || "");

    if (!cleanUsername || !cleanPassword) {
      throw new Error("Ingresa usuario y contraseña.");
    }

    const response = await fetch(API_ENDPOINTS.login, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: cleanUsername,
        password: cleanPassword,
      }),
    });

    const data = await parseApiResponse(response, "No fue posible validar las credenciales.");
    const nextSession = buildSession(data.user, data.accessExpiresAt);

    if (!nextSession) {
      throw new Error("La respuesta de autenticación no contiene un usuario válido.");
    }

    lastServerRefresh = Date.now();
    writeSession(nextSession);
    return nextSession;
  }

  async function syncFromServer({ broadcast = false, emit = true } = {}) {
    try {
      const response = await fetch(API_ENDPOINTS.me, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (response.status === 401) {
        session = null;
        persistUiSession();
        if (emit) emitSessionChanged("unauthenticated");
        return null;
      }

      const data = await parseApiResponse(response, "No fue posible verificar la sesión.");
      const nextSession = buildSession(
        data.user,
        data.accessExpiresAt,
        session?.createdAt || Date.now()
      );

      session = nextSession;
      lastServerRefresh = Date.now();
      persistUiSession();

      if (broadcast && channel) {
        channel.postMessage({ type: session ? "session" : "logout", at: Date.now() });
      }
      if (emit) emitSessionChanged();

      return session;
    } catch (error) {
      console.warn("No fue posible sincronizar la sesión SAS-FIE:", error);
      return session;
    }
  }

  async function refresh() {
    if (!session) return null;

    const response = await fetch(API_ENDPOINTS.refresh, {
      method: "POST",
      credentials: "same-origin",
    });

    if (response.status === 401) {
      await logout("refresh-failed", { notifyServer: false });
      return null;
    }

    const data = await parseApiResponse(response, "No fue posible renovar la sesión.");
    const nextSession = buildSession(
      data.user || session.user,
      data.accessExpiresAt,
      session.createdAt
    );

    if (!nextSession) {
      await logout("refresh-failed", { notifyServer: false });
      return null;
    }

    lastServerRefresh = Date.now();
    writeSession(nextSession, false);
    return nextSession;
  }

  async function logout(reason = "manual", { notifyServer = true } = {}) {
    if (notifyServer && session) {
      try {
        await fetch(API_ENDPOINTS.logout, {
          method: "POST",
          credentials: "same-origin",
        });
      } catch {
        // El cierre local continúa aunque el backend esté temporalmente inaccesible.
      }
    }

    session = null;
    persistUiSession();

    if (channel) {
      channel.postMessage({
        type: "logout",
        reason,
        at: Date.now(),
      });
    }

    emitSessionChanged(reason);
  }

  function touchActivity(force = false) {
    if (!session) return;

    const now = Date.now();

    if (!force && now - lastActivityWrite < ACTIVITY_WRITE_THROTTLE_MS) {
      return;
    }

    lastActivityWrite = now;
    session = {
      ...session,
      lastActivityAt: now,
    };
    persistUiSession();

    if (channel) {
      channel.postMessage({ type: "activity", at: now });
    }

    if (force || now - lastServerRefresh >= SERVER_REFRESH_THROTTLE_MS) {
      lastServerRefresh = now;
      void refresh().catch((error) => {
        console.warn("No fue posible renovar la sesión activa:", error);
      });
    }
  }

  function checkExpiration() {
    if (session && isExpired(session)) {
      void logout("inactivity");
    }
  }

  async function start() {
    // Nunca se confía en localStorage para restaurar una sesión protegida.
    // El servidor es la fuente de verdad en cada carga de página.
    localStorage.removeItem("sasfie.auth.session.v1");

    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", (event) => {
        const message = event.data || {};

        if (message.type === "logout") {
          session = null;
          persistUiSession();
          emitSessionChanged(message.reason || "external");
          return;
        }

        if (message.type === "session") {
          void syncFromServer({ emit: true });
          return;
        }

        if (message.type === "activity" && session) {
          session = {
            ...session,
            lastActivityAt: Math.max(session.lastActivityAt, Number(message.at) || 0),
          };
          persistUiSession();
        }
      });
    }

    [
      "pointermove",
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
      "wheel",
    ].forEach((eventName) => {
      window.addEventListener(eventName, () => touchActivity(false), { passive: true });
    });

    expirationTimer = window.setInterval(checkExpiration, EXPIRATION_CHECK_MS);
    await syncFromServer({ emit: false });
    checkExpiration();

    window.dispatchEvent(
      new CustomEvent("sasfie:auth-ready", {
        detail: { session },
      })
    );
  }

  window.SasFieAuth = Object.freeze({
    mode: AUTH_MODE,
    inactivityMs: INACTIVITY_MS,
    endpoints: API_ENDPOINTS,
    validateUser,
    login,
    logout,
    refresh,
    getSession,
    getUser,
    isAuthenticated,
    touchActivity,
  });

  void start();
})();
