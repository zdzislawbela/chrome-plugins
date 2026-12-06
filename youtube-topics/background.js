// YouTube Tematy: część działająca w tle.
//
// Wszystkie zmiany na koncie YouTube (playlisty, filmy) i wyszukiwanie idą przez
// oficjalne YouTube Data API v3. Logowanie: OAuth Google przez chrome.identity,
// z Client ID z Twojego projektu Google Cloud (wpisujesz go raz na stronie głównej YouTube).

const API = "https://www.googleapis.com/youtube/v3";
const SCOPE = "https://www.googleapis.com/auth/youtube";

// ---------- Włącznik (kliknięcie ikony) ----------

// Na ikonie: "OFF" gdy wtyczka wyłączona, inaczej liczba nowych filmów z codziennego
// przeglądu, których jeszcze nie zacząłeś oglądać.
async function refreshBadge() {
  const { enabled = true, newVideos = {} } = await chrome.storage.local.get(["enabled", "newVideos"]);
  const fresh = Object.keys(newVideos).length;
  await chrome.action.setBadgeBackgroundColor({ color: enabled ? "#065fd4" : "#c00" });
  await chrome.action.setBadgeText({ text: !enabled ? "OFF" : fresh ? String(Math.min(fresh, 99)) : "" });
  await chrome.action.setTitle({
    title: !enabled
      ? "YouTube Tematy: wyłączone (kliknij, aby włączyć)"
      : fresh
        ? `YouTube Tematy: ${fresh} nowych filmów z przeglądu`
        : "YouTube Tematy: włącz / wyłącz",
  });
}

chrome.action.onClicked.addListener(async () => {
  const { enabled = true } = await chrome.storage.local.get("enabled");
  await chrome.storage.local.set({ enabled: !enabled });
  await refreshBadge();
});

chrome.runtime.onInstalled.addListener(refreshBadge);
chrome.runtime.onStartup.addListener(refreshBadge);

// ---------- Logowanie Google ----------

class AuthRequired extends Error {
  constructor() {
    super("AUTH_REQUIRED");
  }
}

// Token trzymamy w chrome.storage.session: przeżywa uśpienie service workera,
// ale znika po zamknięciu przeglądarki.
async function cachedToken() {
  const { token, tokenExp = 0 } = await chrome.storage.session.get(["token", "tokenExp"]);
  return token && Date.now() < tokenExp - 60_000 ? token : null;
}

async function getToken(interactive) {
  const cached = await cachedToken();
  if (cached) return cached;

  const { clientId } = await chrome.storage.sync.get("clientId");
  if (!clientId) throw new Error("NO_CLIENT_ID");

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "token",
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: SCOPE,
    include_granted_scopes: "true",
  });
  // Bez okna logowania: Google odda token tylko, jeśli zgoda była już udzielona.
  if (!interactive) params.set("prompt", "none");

  let responseUrl;
  try {
    responseUrl = await chrome.identity.launchWebAuthFlow({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
      interactive,
    });
  } catch {
    if (!interactive) throw new AuthRequired();
    throw new Error("Logowanie zostało przerwane.");
  }

  const answer = new URLSearchParams(new URL(responseUrl).hash.slice(1));
  if (answer.get("error")) {
    if (!interactive) throw new AuthRequired();
    throw new Error(`Google odmówił logowania: ${answer.get("error")}`);
  }
  const token = answer.get("access_token");
  const tokenExp = Date.now() + Number(answer.get("expires_in") || 3600) * 1000;
  await chrome.storage.session.set({ token, tokenExp });
  return token;
}

// ---------- Wywołania API ----------

async function api(method, path, query = {}, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken(false);
    const url = `${API}/${path}?${new URLSearchParams(query)}`;
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && attempt === 0) {
      // Token wygasł: kasujemy go i próbujemy raz jeszcze z nowym.
      await chrome.storage.session.remove(["token", "tokenExp"]);
      continue;
    }
    if (res.status === 204) return {};
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = json.error?.errors?.[0]?.reason;
      if (reason === "quotaExceeded") {
        throw new Error("Wyczerpany dzienny limit YouTube API. Spróbuj jutro.");
      }
      throw new Error(json.error?.message || `YouTube API: błąd ${res.status}`);
    }
    return json;
  }
  throw new AuthRequired();
}

// "PT1H2M3S" -> 3723 sekundy
function seconds(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || "");
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

// 3723 -> "1:02:03"
function clock(total) {
  if (!total) return "";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// Szczegóły filmów (długość, wyświetlenia) partiami po 50.
async function videoDetails(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const r = await api("GET", "videos", {
      part: "contentDetails,statistics,snippet",
      id: chunk.join(","),
      maxResults: "50",
    });
    for (const v of r.items || []) {
      const sec = seconds(v.contentDetails?.duration);
      out[v.id] = {
        seconds: sec,
        length: clock(sec),
        views: Number(v.statistics?.viewCount || 0),
        channel: v.snippet?.channelTitle || "",
        publishedAt: v.snippet?.publishedAt || "",
        title: v.snippet?.title || "",
      };
    }
  }
  return out;
}

const ops = {
  // Raport codziennego przeglądu (wysyła go Claude przez most na stronie).
  // added: [{ topic, playlistId, videoId, title, channel, length, reason }]
  // skipped: [{ topic, reason }], note: krótkie podsumowanie
  async report({ added = [], skipped = [], note = "" }) {
    const clean = (a) => (Array.isArray(a) ? a.slice(0, 50) : []);
    const review = { at: Date.now(), added: clean(added), skipped: clean(skipped), note: String(note).slice(0, 500) };
    const { newVideos = {} } = await chrome.storage.local.get("newVideos");
    for (const v of review.added) if (v && v.videoId) newVideos[v.videoId] = review.at;
    // Nieruszone przez 14 dni przestają być "nowe", żeby licznik nie rósł bez końca.
    for (const [id, t] of Object.entries(newVideos)) if (review.at - t > 14 * 864e5) delete newVideos[id];
    await chrome.storage.local.set({ lastReview: review, newVideos });
    await refreshBadge();
    return { ok: true };
  },

  // Film z przeglądu został zaczęty: znika z "Nowe" i z licznika na ikonie.
  async seen({ videoId }) {
    const { newVideos = {} } = await chrome.storage.local.get("newVideos");
    if (videoId in newVideos) {
      delete newVideos[videoId];
      await chrome.storage.local.set({ newVideos });
      await refreshBadge();
    }
    return { ok: true };
  },

  // Czy jest Client ID i czy logowanie działa bez okna.
  async status() {
    const { clientId } = await chrome.storage.sync.get("clientId");
    if (!clientId) return { clientId: false, connected: false };
    try {
      await getToken(false);
      return { clientId: true, connected: true };
    } catch {
      return { clientId: true, connected: false };
    }
  },

  async connect() {
    await chrome.storage.session.remove(["token", "tokenExp"]);
    await getToken(true);
    return { connected: true };
  },

  async setClientId({ clientId }) {
    const id = String(clientId || "").trim();
    if (!/\.apps\.googleusercontent\.com$/.test(id)) {
      throw new Error("Client ID kończy się na .apps.googleusercontent.com");
    }
    await chrome.storage.sync.set({ clientId: id });
    await chrome.storage.session.remove(["token", "tokenExp"]);
    return { ok: true };
  },

  redirectUrl() {
    return { redirectUrl: chrome.identity.getRedirectURL() };
  },

  // Nowa prywatna playlista.
  async create({ title, description = "" }) {
    const r = await api(
      "POST",
      "playlists",
      { part: "snippet,status" },
      {
        snippet: { title, description: description.slice(0, 4900) },
        status: { privacyStatus: "private" },
      }
    );
    return { playlistId: r.id };
  },

  // Filmy w playliście, w kolejności playlisty (do 200).
  async list({ playlistId }) {
    const items = [];
    let pageToken;
    do {
      const r = await api("GET", "playlistItems", {
        part: "snippet,contentDetails",
        playlistId,
        maxResults: "50",
        ...(pageToken ? { pageToken } : {}),
      });
      for (const it of r.items || []) {
        const videoId = it.contentDetails?.videoId || it.snippet?.resourceId?.videoId;
        // Filmy usunięte lub prywatne cudzych kanałów nie mają tytułu do pokazania.
        if (!videoId || /^(Deleted|Private) video$/.test(it.snippet?.title || "")) continue;
        items.push({
          itemId: it.id,
          videoId,
          title: it.snippet?.title || "",
          channel: it.snippet?.videoOwnerChannelTitle || "",
        });
      }
      pageToken = r.nextPageToken;
    } while (pageToken && items.length < 200);

    const details = await videoDetails(items.map((i) => i.videoId));
    return {
      items: items.map((i) => ({
        ...i,
        length: details[i.videoId]?.length || "",
        channel: i.channel || details[i.videoId]?.channel || "",
      })),
    };
  },

  async add({ playlistId, videoId }) {
    const r = await api(
      "POST",
      "playlistItems",
      { part: "snippet" },
      { snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } }
    );
    return { itemId: r.id };
  },

  async moveToTop({ playlistId, itemId, videoId }) {
    await api(
      "PUT",
      "playlistItems",
      { part: "snippet" },
      {
        id: itemId,
        snippet: { playlistId, position: 0, resourceId: { kind: "youtube#video", videoId } },
      }
    );
    return { ok: true };
  },

  async remove({ itemId }) {
    await api("DELETE", "playlistItems", { id: itemId });
    return { ok: true };
  },

  // Wyszukiwanie filmów z długością i liczbą wyświetleń.
  // Kosztuje 100 jednostek dziennego limitu (10 000), więc używać oszczędnie.
  async search({ q, maxResults = 10, publishedAfter, relevanceLanguage }) {
    const r = await api("GET", "search", {
      part: "snippet",
      type: "video",
      q,
      maxResults: String(Math.min(25, maxResults)),
      ...(publishedAfter ? { publishedAfter } : {}),
      ...(relevanceLanguage ? { relevanceLanguage } : {}),
    });
    const ids = (r.items || []).map((i) => i.id?.videoId).filter(Boolean);
    const details = await videoDetails(ids);
    return {
      items: ids.map((id) => ({ videoId: id, ...details[id] })),
    };
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const fn = msg && ops[msg.op];
  if (!fn) return false;
  Promise.resolve()
    .then(() => fn(msg.args || {}))
    .then((result) => sendResponse({ result }))
    .catch((err) =>
      sendResponse({ error: err instanceof AuthRequired ? "AUTH_REQUIRED" : String(err.message || err) })
    );
  return true; // odpowiedź asynchroniczna
});
