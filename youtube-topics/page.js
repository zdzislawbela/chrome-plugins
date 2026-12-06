// Działa w kontekście strony YouTube (MAIN world), bo tylko tu jest dostęp
// do konfiguracji strony (ytcfg) potrzebnej, żeby zmieniać playlisty na koncie użytkownika
// tak samo, jak robi to sam YouTube.
//
// Komunikacja przez window.postMessage:
//   żądanie:   { __ytt: "req", id, op, args }
//   odpowiedź: { __ytt: "res", id, result } albo { __ytt: "res", id, error }
//
// Operacje:
//   create    { title }                      -> { playlistId }   nowa prywatna playlista
//   add       { playlistId, videoId }        -> { ok }           dodaje film na koniec
//   moveToTop { playlistId, setVideoId, firstSetVideoId } -> { ok } przenosi film na górę
//   remove    { playlistId, setVideoId }     -> { ok }           usuwa film z playlisty
(() => {
  async function sha1(text) {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function innertube(endpoint, body) {
    const cfg = window.ytcfg;
    if (!cfg || !cfg.get("LOGGED_IN")) throw new Error("Zaloguj się na YouTube.");
    const sapisid = (document.cookie.match(/(?:^|; )SAPISID=([^;]+)/) || [])[1];
    if (!sapisid) throw new Error("Brak sesji YouTube.");
    const origin = "https://www.youtube.com";
    const ts = Math.floor(Date.now() / 1000);
    const hash = await sha1(`${ts} ${sapisid} ${origin}`);
    const res = await fetch(
      `/youtubei/v1/${endpoint}?key=${cfg.get("INNERTUBE_API_KEY")}&prettyPrint=false`,
      {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: `SAPISIDHASH ${ts}_${hash}`,
          "X-Origin": origin,
          "X-Goog-AuthUser": String(cfg.get("SESSION_INDEX") || 0),
          "X-Youtube-Client-Name": String(cfg.get("INNERTUBE_CONTEXT_CLIENT_NAME")),
          "X-Youtube-Client-Version": cfg.get("INNERTUBE_CLIENT_VERSION"),
        },
        body: JSON.stringify({ context: cfg.get("INNERTUBE_CONTEXT"), ...body }),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      throw new Error((json.error && json.error.message) || `YouTube odpowiedział ${res.status}`);
    }
    return json;
  }

  const ops = {
    async create({ title }) {
      const j = await innertube("playlist/create", {
        title,
        privacyStatus: "PRIVATE",
        videoIds: [],
      });
      if (!j.playlistId) throw new Error("YouTube nie zwrócił identyfikatora playlisty.");
      return { playlistId: j.playlistId };
    },
    async add({ playlistId, videoId }) {
      await innertube("browse/edit_playlist", {
        playlistId,
        actions: [{ action: "ACTION_ADD_VIDEO", addedVideoId: videoId }],
      });
      return { ok: true };
    },
    async moveToTop({ playlistId, setVideoId, firstSetVideoId }) {
      if (!firstSetVideoId || firstSetVideoId === setVideoId) return { ok: true };
      await innertube("browse/edit_playlist", {
        playlistId,
        actions: [
          {
            action: "ACTION_MOVE_VIDEO_BEFORE",
            setVideoId,
            movedSetVideoIdSuccessor: firstSetVideoId,
          },
        ],
      });
      return { ok: true };
    },
    async remove({ playlistId, setVideoId }) {
      await innertube("browse/edit_playlist", {
        playlistId,
        actions: [{ action: "ACTION_REMOVE_VIDEO", setVideoId }],
      });
      return { ok: true };
    },
  };

  window.addEventListener("message", async (e) => {
    if (e.source !== window || !e.data || e.data.__ytt !== "req") return;
    const { id, op, args } = e.data;
    try {
      if (!ops[op]) throw new Error(`Nieznana operacja: ${op}`);
      const result = await ops[op](args || {});
      window.postMessage({ __ytt: "res", id, result }, "*");
    } catch (err) {
      window.postMessage({ __ytt: "res", id, error: String((err && err.message) || err) }, "*");
    }
  });
})();
