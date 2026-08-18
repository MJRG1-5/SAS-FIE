(() => {
  "use strict";

  /*
   * Capa de autenticación de SAS-FIE.
   *
   * MODO ACTUAL: "mock"
   * - No usa credenciales reales.
   * - No genera ni guarda access/refresh tokens.
   * - localStorage contiene SOLO metadatos no sensibles de la sesión demo.
   *
   * MODO FUTURO: "api"
   * - El backend deberá validar contra la DB.
   * - Access y refresh token deben viajar en cookies HttpOnly/SameSite.
   * - El frontend nunca debe guardar refresh tokens en localStorage.
   */
  const AUTH_MODE = "mock";

  const SESSION_KEY = "sasfie.auth.session.v1";
  const CHANNEL_NAME = "sasfie-auth";
  const INACTIVITY_MS = 30 * 60 * 1000;
  const ACTIVITY_WRITE_THROTTLE_MS = 5000;
  const EXPIRATION_CHECK_MS = 15000;

  const API_ENDPOINTS = Object.freeze({
    validateUser: "/api/auth/validate-user",
    login: "/api/auth/login",
    refresh: "/api/auth/refresh",
    logout: "/api/auth/logout",
    me: "/api/auth/me",
  });

  // Credencial EXCLUSIVAMENTE de demostración. No representa una cuenta real
  // ni concede acceso a ningún servicio externo. Se eliminará al conectar la DB.
  const MOCK_USER = Object.freeze({
    id: "mock:operador.sasfie",
    username: "operador.sasfie",
    displayName: "Operador Demo",
    password: "SAS-FIE2026!",
  });

  let session = null;
  let lastActivityWrite = 0;
  let expirationTimer = null;
  let channel = null;

  function safeParse(value) {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function normalizeUser(user) {
    if (!user || typeof user !== "object") return null;

    const username = String(user.username || user.name || "").trim();
    if (!username) return null;

    return {
      id: String(user.id || username),
      username,
      displayName: String(user.displayName || user.fullName || username).trim() || username,
    };
  }

  function readStoredSession() {
    const stored = safeParse(localStorage.getItem(SESSION_KEY));
    if (!stored?.user || !stored?.lastActivityAt) return null;

    const user = normalizeUser(stored.user);
    const lastActivityAt = Number(stored.lastActivityAt);

    if (!user || !Number.isFinite(lastActivityAt)) return null;

    return {
      user,
      createdAt: Number(stored.createdAt) || lastActivityAt,
      lastActivityAt,
      mode: stored.mode === "api" ? "api" : "mock",
      accessExpiresAt: Number(stored.accessExpiresAt) || null,
    };
  }

  function isExpired(candidate = session) {
    if (!candidate) return true;
    return Date.now() - candidate.lastActivityAt >= INACTIVITY_MS;
  }

  function writeSession(nextSession, broadcast = true) {
    session = nextSession;

    if (session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }

    if (broadcast && channel) {
      channel.postMessage({
        type: "session",
        session,
        at: Date.now(),
      });
    }

    window.dispatchEvent(
      new CustomEvent("sasfie:auth-changed", {
        detail: { session },
      })
    );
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

  function prettifyUsername(username) {
    return username
      .replace(/[._-]+/g, " ")
      .replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
  }

  async function validateUser(username) {
    const cleanUsername = String(username || "").trim();

    if (!cleanUsername) {
      throw new Error("Ingresa tu nombre de usuario.");
    }

    if (AUTH_MODE === "mock") {
      if (cleanUsername.toLowerCase() !== MOCK_USER.username.toLowerCase()) {
        throw new Error("No se encontró el usuario.");
      }

      return {
        id: MOCK_USER.id,
        username: MOCK_USER.username,
        displayName: MOCK_USER.displayName,
      };
    }

    const response = await fetch(API_ENDPOINTS.validateUser, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: cleanUsername }),
    });

    if (!response.ok) {
      throw new Error(
        response.status === 404
          ? "No se encontró el usuario."
          : "No fue posible validar el usuario."
      );
    }

    const data = await response.json();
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

    if (AUTH_MODE === "mock") {
      const userMatches = cleanUsername.toLowerCase() === MOCK_USER.username.toLowerCase();
      const passwordMatches = cleanPassword === MOCK_USER.password;

      if (!userMatches || !passwordMatches) {
        throw new Error("Credenciales inválidas.");
      }

      // La contraseña NO se conserva ni se escribe en localStorage.
      const now = Date.now();
      const nextSession = {
        user: {
          id: MOCK_USER.id,
          username: MOCK_USER.username,
          displayName: MOCK_USER.displayName,
        },
        createdAt: now,
        lastActivityAt: now,
        mode: "mock",
        accessExpiresAt: null,
      };

      writeSession(nextSession);
      return nextSession;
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

    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? "Credenciales inválidas."
          : "No fue posible validar las credenciales."
      );
    }

    /*
     * Contrato esperado del backend:
     * {
     *   "user": { "id": "...", "username": "...", "displayName": "..." },
     *   "accessExpiresAt": 1780000000000
     * }
     *
     * El access token y refresh token NO se esperan en el JSON.
     * Deben establecerse mediante Set-Cookie HttpOnly desde el backend.
     */
    const data = await response.json();
    const user = normalizeUser(data.user);

    if (!user) {
      throw new Error("La respuesta de autenticación no contiene un usuario válido.");
    }

    const now = Date.now();
    const nextSession = {
      user,
      createdAt: now,
      lastActivityAt: now,
      mode: "api",
      accessExpiresAt: Number(data.accessExpiresAt) || null,
    };

    writeSession(nextSession);
    return nextSession;
  }

  async function refresh() {
    if (AUTH_MODE !== "api" || !session) return session;

    const response = await fetch(API_ENDPOINTS.refresh, {
      method: "POST",
      credentials: "same-origin",
    });

    if (!response.ok) {
      await logout("refresh-failed");
      return null;
    }

    const data = await response.json();
    const user = normalizeUser(data.user) || session.user;

    const nextSession = {
      ...session,
      user,
      accessExpiresAt: Number(data.accessExpiresAt) || session.accessExpiresAt,
      lastActivityAt: Date.now(),
    };

    writeSession(nextSession);
    return nextSession;
  }

  async function logout(reason = "manual") {
    if (AUTH_MODE === "api" && session) {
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
    localStorage.removeItem(SESSION_KEY);

    if (channel) {
      channel.postMessage({
        type: "logout",
        reason,
        at: Date.now(),
      });
    }

    window.dispatchEvent(
      new CustomEvent("sasfie:auth-changed", {
        detail: { session: null, reason },
      })
    );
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

    localStorage.setItem(SESSION_KEY, JSON.stringify(session));

    if (channel) {
      channel.postMessage({
        type: "activity",
        lastActivityAt: now,
      });
    }
  }

  function handleExternalSession(nextSession) {
    if (!nextSession) {
      session = null;
    } else {
      session = nextSession;
    }

    window.dispatchEvent(
      new CustomEvent("sasfie:auth-changed", {
        detail: { session },
      })
    );
  }

  function checkExpiration() {
    if (session && isExpired(session)) {
      void logout("inactivity");
    }
  }

  function start() {
    const stored = readStoredSession();

    if (stored && !isExpired(stored)) {
      session = stored;
    } else if (stored) {
      localStorage.removeItem(SESSION_KEY);
    }

    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", (event) => {
        const message = event.data || {};

        if (message.type === "logout") {
          handleExternalSession(null);
          return;
        }

        if (message.type === "session") {
          handleExternalSession(message.session || null);
          return;
        }

        if (
          message.type === "activity"
          && session
          && Number(message.lastActivityAt) > session.lastActivityAt
        ) {
          session = {
            ...session,
            lastActivityAt: Number(message.lastActivityAt),
          };
        }
      });
    }

    window.addEventListener("storage", (event) => {
      if (event.key !== SESSION_KEY) return;

      const updated = readStoredSession();
      handleExternalSession(updated && !isExpired(updated) ? updated : null);
    });

    [
      "pointermove",
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
      "wheel",
    ].forEach((eventName) => {
      window.addEventListener(
        eventName,
        () => touchActivity(false),
        { passive: true }
      );
    });

    expirationTimer = window.setInterval(checkExpiration, EXPIRATION_CHECK_MS);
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

  start();
})();
