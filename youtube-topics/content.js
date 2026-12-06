// YouTube Tematy: strona główna z Twoimi tematami zamiast podpowiedzi algorytmu.
//
// Temat = nazwa + prywatna playlista na koncie YouTube. Lista tematów jest
// w chrome.storage.sync, więc przenosi się między komputerami z tym samym kontem Chrome.
// Kolejność filmów w temacie: rozpoczęte, potem nieobejrzane w kolejności playlisty
// (na górze playlisty są najbardziej polecane), na końcu obejrzane.
(() => {
  const ON = "data-ytt-on";
  const HOME = "data-ytt-home";
  const SHOW_PER_TOPIC = 12;
  const WATCHED = 90; // procent, od którego film uznajemy za obejrzany
  const DESC_PLACEHOLDER =
    "Opis dla codziennego przeglądu (opcjonalnie): czego szukać, poziom, język, czego unikać. " +
    "Np. „Docker i AWS pod pracę Full-Stack, średnio zaawansowane, PL lub EN, bez clickbaitów”.";

  let enabled = true;
  let topics = [];
  let root = null;
  let renderToken = 0;

  // ---------- Połączenie z częścią w tle (YouTube Data API) ----------

  function bg(op, args) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ op, args }, (res) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!res) return reject(new Error("Brak odpowiedzi wtyczki."));
        res.error ? reject(new Error(res.error)) : resolve(res.result);
      });
    });
  }

  // Most dla codziennego przeglądu Claude: skrypt uruchomiony na stronie youtube.com
  // wysyła { __ytt: "req", id, op, args } przez window.postMessage i dostaje odpowiedź
  // { __ytt: "res", id, result | error }. Udostępniamy tylko te operacje.
  const PAGE_OPS = new Set(["status", "list", "add", "moveToTop", "search", "create", "report"]);
  window.addEventListener("message", async (e) => {
    if (e.source !== window || !e.data || e.data.__ytt !== "req") return;
    const { id, op, args } = e.data;
    try {
      if (!PAGE_OPS.has(op)) throw new Error(`Operacja niedostępna: ${op}`);
      const result = await bg(op, args);
      window.postMessage({ __ytt: "res", id, result }, "*");
    } catch (err) {
      window.postMessage({ __ytt: "res", id, error: err.message }, "*");
    }
  });

  // ---------- Postęp oglądania ----------
  //
  // YouTube Data API nie udostępnia postępu oglądania, więc wtyczka zapisuje go sama,
  // gdy oglądasz film w tej przeglądarce (procent w chrome.storage.local).
  // Filmów oglądanych na telefonie czy telewizorze nie widzi.

  const MAX_PROGRESS_ENTRIES = 1000;
  let lastSaved = { videoId: null, percent: -1 };

  async function saveProgress(videoId, percent) {
    if (!videoId || percent === lastSaved.percent && videoId === lastSaved.videoId) return;
    lastSaved = { videoId, percent };
    const { progress = {} } = await chrome.storage.local.get("progress");
    progress[videoId] = { p: percent, t: Date.now() };
    const keys = Object.keys(progress);
    if (keys.length > MAX_PROGRESS_ENTRIES) {
      keys
        .sort((a, b) => progress[a].t - progress[b].t)
        .slice(0, keys.length - MAX_PROGRESS_ENTRIES)
        .forEach((k) => delete progress[k]);
    }
    await chrome.storage.local.set({ progress });
    bg("seen", { videoId }).catch(() => {});
  }

  function trackProgress() {
    if (location.pathname !== "/watch") return;
    const videoId = new URLSearchParams(location.search).get("v");
    const player = document.querySelector("#movie_player");
    const video = document.querySelector("#movie_player video");
    if (!videoId || !video || !video.duration || !isFinite(video.duration)) return;
    if (player && player.classList.contains("ad-showing")) return; // reklama, nie film
    const percent = video.ended ? 100 : Math.round((video.currentTime / video.duration) * 100);
    if (percent > 0) saveProgress(videoId, percent);
  }
  setInterval(trackProgress, 5000);

  async function readProgress() {
    const { progress = {} } = await chrome.storage.local.get("progress");
    return progress;
  }

  // ---------- Dane playlisty ----------

  async function loadPlaylist(playlistId) {
    const [{ items }, progress] = await Promise.all([bg("list", { playlistId }), readProgress()]);
    return items.map((v) => ({ ...v, progress: progress[v.videoId]?.p || 0 }));
  }

  function sortItems(items) {
    const started = items.filter((v) => v.progress > 0 && v.progress < WATCHED);
    const fresh = items.filter((v) => v.progress === 0);
    const watched = items.filter((v) => v.progress >= WATCHED);
    return [...started, ...fresh, ...watched];
  }

  function playlistIdFrom(input) {
    const s = (input || "").trim();
    const m = s.match(/[?&]list=([\w-]+)/);
    if (m) return m[1];
    if (/^(PL|FL|LL|WL|OL|UU)[\w-]*$/.test(s)) return s;
    return null;
  }

  // ---------- Zapis tematów ----------

  async function loadTopics() {
    const { topics: t = [] } = await chrome.storage.sync.get("topics");
    topics = Array.isArray(t) ? t : [];
  }

  async function saveTopics() {
    await chrome.storage.sync.set({ topics });
  }

  // ---------- Widok ----------

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) node.setAttribute(k, v);
    }
    for (const c of children) if (c) node.append(c);
    return node;
  }

  function ensureRoot() {
    const host = document.querySelector("ytd-page-manager#page-manager");
    if (!host) return null;
    if (!root) root = el("div", { id: "ytt-home" });
    if (root.parentElement !== host) host.prepend(root);
    return root;
  }

  function videoCard(v, playlistId) {
    const state =
      v.progress >= WATCHED ? "watched" : v.progress > 0 ? "started" : "fresh";
    const href = `/watch?v=${encodeURIComponent(v.videoId)}&list=${encodeURIComponent(playlistId)}`;
    return el(
      "a",
      { class: `ytt-card ytt-${state}`, href, "data-video-id": v.videoId },
      el(
        "div",
        { class: "ytt-thumb" },
        el("img", {
          src: `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/mqdefault.jpg`,
          alt: "",
          loading: "lazy",
        }),
        v.length ? el("span", { class: "ytt-len", text: v.length }) : null,
        state === "started" ? el("span", { class: "ytt-badge", text: "Rozpoczęte" }) : null,
        state === "fresh" && newVideos[v.videoId]
          ? el("span", { class: "ytt-badge ytt-badge-new", text: "Nowe" })
          : null,
        v.progress > 0
          ? el(
              "div",
              { class: "ytt-progress" },
              el("div", { style: `width:${Math.min(100, v.progress)}%` })
            )
          : null
      ),
      el("div", { class: "ytt-title", text: v.title }),
      el("div", { class: "ytt-channel", text: v.channel })
    );
  }

  function topicSection(topic, index) {
    // data-description czyta codzienny przegląd Claude: to wskazówka, jakich filmów szukać.
    const section = el("section", {
      class: "ytt-topic",
      "data-topic": topic.name,
      "data-playlist-id": topic.playlistId,
      "data-description": topic.description || "",
    });

    // Opis tematu: podgląd i edycja w miejscu.
    const descText = el("p", {
      class: topic.description ? "ytt-desc" : "ytt-desc ytt-desc-empty",
      text:
        topic.description ||
        "Brak opisu. Dopisz, czego szukać, żeby codzienny przegląd dobierał trafne filmy.",
    });
    const descInput = el("textarea", {
      class: "ytt-input ytt-desc-input",
      rows: "3",
      maxlength: "1000",
      placeholder: DESC_PLACEHOLDER,
    });
    descInput.value = topic.description || "";
    const descEditor = el(
      "div",
      { class: "ytt-desc-editor", hidden: "" },
      descInput,
      el(
        "div",
        { class: "ytt-desc-buttons" },
        el("button", {
          class: "ytt-btn ytt-primary",
          text: "Zapisz opis",
          onclick: async () => {
            topics[index] = { ...topics[index], description: descInput.value.trim() };
            await saveTopics();
            render();
          },
        }),
        el("button", {
          class: "ytt-btn",
          text: "Anuluj",
          onclick: () => {
            descInput.value = topic.description || "";
            descEditor.hidden = true;
            descText.hidden = false;
          },
        })
      )
    );
    const editDescBtn = el("button", {
      class: "ytt-btn",
      title: "Opis mówi codziennemu przeglądowi, jakich filmów szukać",
      text: "Opis",
      onclick: () => {
        descText.hidden = !descText.hidden;
        descEditor.hidden = !descEditor.hidden;
        if (!descEditor.hidden) descInput.focus();
      },
    });

    const removeBtn = el("button", {
      class: "ytt-btn ytt-danger",
      title: "Usuwa temat z tej strony. Playlista na YouTube zostaje.",
      text: "Usuń",
    });
    removeBtn.addEventListener("click", async () => {
      // Dwa kliknięcia zamiast okna potwierdzenia.
      if (removeBtn.dataset.armed !== "1") {
        removeBtn.dataset.armed = "1";
        removeBtn.textContent = "Na pewno?";
        setTimeout(() => {
          removeBtn.dataset.armed = "";
          removeBtn.textContent = "Usuń";
        }, 3000);
        return;
      }
      topics.splice(index, 1);
      await saveTopics();
      render();
    });

    const move = (delta) => async () => {
      const j = index + delta;
      if (j < 0 || j >= topics.length) return;
      [topics[index], topics[j]] = [topics[j], topics[index]];
      await saveTopics();
      render();
    };

    section.append(
      el(
        "header",
        { class: "ytt-topic-head" },
        el("a", {
          class: "ytt-topic-name",
          href: `/playlist?list=${encodeURIComponent(topic.playlistId)}`,
          text: topic.name,
        }),
        el("span", { class: "ytt-count", text: "" }),
        el(
          "div",
          { class: "ytt-actions" },
          el("button", { class: "ytt-btn", title: "Wyżej", text: "↑", onclick: move(-1) }),
          el("button", { class: "ytt-btn", title: "Niżej", text: "↓", onclick: move(1) }),
          editDescBtn,
          removeBtn
        )
      ),
      descText,
      descEditor,
      el("div", { class: "ytt-grid" }, el("div", { class: "ytt-muted", text: "Wczytuję…" }))
    );
    return section;
  }

  function addForm() {
    const name = el("input", {
      class: "ytt-input",
      type: "text",
      placeholder: "Nowy temat, np. Behawiorysta border collie",
      maxlength: "150",
    });
    const link = el("input", {
      class: "ytt-input ytt-input-small",
      type: "text",
      placeholder: "Link do istniejącej playlisty (opcjonalnie)",
    });
    const desc = el("textarea", {
      class: "ytt-input ytt-desc-input",
      rows: "2",
      maxlength: "1000",
      placeholder: DESC_PLACEHOLDER,
    });
    const status = el("span", { class: "ytt-status" });
    const btn = el("button", { class: "ytt-btn ytt-primary", type: "submit", text: "Dodaj temat" });

    const form = el("form", { class: "ytt-form" }, name, link, btn, desc, status);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = name.value.trim();
      if (!title) {
        name.focus();
        return;
      }
      btn.disabled = true;
      status.textContent = "Tworzę playlistę…";
      try {
        let playlistId = null;
        if (link.value.trim()) {
          playlistId = playlistIdFrom(link.value);
          if (!playlistId) throw new Error("To nie wygląda na link do playlisty.");
        } else {
          ({ playlistId } = await bg("create", { title, description: desc.value.trim() }));
        }
        topics.push({ name: title, playlistId, description: desc.value.trim() });
        await saveTopics();
        render();
      } catch (err) {
        status.textContent = err.message;
        btn.disabled = false;
      }
    });
    return form;
  }

  // Panel pierwszego uruchomienia: Client ID z Google Cloud, potem logowanie.
  async function connectPanel(status) {
    const box = el("div", { class: "ytt-setup" });
    const statusLine = el("p", { class: "ytt-status" });

    if (!status.clientId) {
      const { redirectUrl } = await bg("redirectUrl").catch(() => ({ redirectUrl: "" }));
      const input = el("input", {
        class: "ytt-input",
        type: "text",
        placeholder: "Client ID, np. 1234567890-abc.apps.googleusercontent.com",
      });
      const save = el("button", { class: "ytt-btn ytt-primary", text: "Zapisz" });
      save.addEventListener("click", async () => {
        save.disabled = true;
        try {
          await bg("setClientId", { clientId: input.value });
          render();
        } catch (err) {
          statusLine.textContent = err.message;
          save.disabled = false;
        }
      });
      box.append(
        el("h2", { class: "ytt-h2", text: "Połącz wtyczkę z YouTube Data API" }),
        el("p", {
          text:
            "Wtyczka zmienia Twoje playlisty przez oficjalne API Google. Potrzebuje do tego " +
            "Client ID z Twojego projektu Google Cloud (instrukcja w youtube-topics/README.md).",
        }),
        el("p", { text: "Adres przekierowania do wpisania w Google Cloud:" }),
        el("code", { class: "ytt-code", text: redirectUrl }),
        el("div", { class: "ytt-form" }, input, save),
        statusLine
      );
      return box;
    }

    const connect = el("button", { class: "ytt-btn ytt-primary", text: "Połącz z kontem YouTube" });
    connect.addEventListener("click", async () => {
      connect.disabled = true;
      statusLine.textContent = "Otwieram logowanie Google…";
      try {
        await bg("connect");
        render();
      } catch (err) {
        statusLine.textContent = err.message;
        connect.disabled = false;
      }
    });
    const reset = el("button", { class: "ytt-btn", text: "Zmień Client ID" });
    reset.addEventListener("click", async () => {
      await chrome.storage.sync.remove("clientId");
      render();
    });
    box.append(
      el("h2", { class: "ytt-h2", text: "Połącz z kontem YouTube" }),
      el("p", {
        text:
          "Google zapyta o zgodę na zarządzanie Twoimi playlistami YouTube. " +
          "Zgoda obowiązuje do jej odwołania na myaccount.google.com.",
      }),
      el("div", { class: "ytt-desc-buttons" }, connect, reset),
      statusLine
    );
    return box;
  }

  // ---------- Codzienny przegląd: pasek z informacją ----------

  let newVideos = {};
  const REVIEW_HOUR = 9; // przegląd startuje o 8:54; po 9:30 brak raportu znaczy, że się nie odbył

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function reviewBar(review) {
    const now = new Date();
    const hm = (d) => d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
    const day = (d) => d.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" });
    const box = el("div", { class: "ytt-review" });
    if (!review) {
      box.append(el("strong", { text: "Codzienny przegląd: " }), "jeszcze się nie odbył. Claude dokłada filmy codziennie o 8:54, gdy Mac jest włączony, a Chrome otwarty.");
      return box;
    }
    const at = new Date(review.at);
    const today = sameDay(at, now);
    const late = now.getHours() * 60 + now.getMinutes() > REVIEW_HOUR * 60 + 30;
    if (!today && late) box.classList.add("ytt-review-missed");
    const head = today
      ? `Dzisiejszy przegląd (${hm(at)}): `
      : late
        ? `Dziś przeglądu nie było (Mac uśpiony albo Chrome zamknięty o 8:54). Ostatni: ${day(at)}, ${hm(at)}: `
        : `Ostatni przegląd (${day(at)}, ${hm(at)}): `;
    const n = review.added.length;
    const byTopic = {};
    for (const v of review.added) byTopic[v.topic || "?"] = (byTopic[v.topic || "?"] || 0) + 1;
    const summary = n
      ? `dodano ${n} ${n === 1 ? "film" : n < 5 ? "filmy" : "filmów"} (${Object.entries(byTopic).map(([t, c]) => `${t}: ${c}`).join(", ")}).`
      : "nic nie dodano.";
    box.append(el("strong", { text: head }), summary);
    const details = el("details", { class: "ytt-review-details" }, el("summary", { text: "Szczegóły" }));
    for (const v of review.added)
      details.append(el("div", { text: `+ ${v.topic}: ${v.title}${v.channel ? ` (${v.channel}${v.length ? `, ${v.length}` : ""})` : ""}${v.reason ? `. ${v.reason}` : ""}` }));
    for (const s of review.skipped) details.append(el("div", { class: "ytt-muted", text: `– ${s.topic}: ${s.reason}` }));
    if (review.note) details.append(el("div", { class: "ytt-muted", text: review.note }));
    if (review.added.length || review.skipped.length || review.note) box.append(details);
    return box;
  }

  async function render() {
    const host = ensureRoot();
    if (!host) return;
    const token = ++renderToken;
    const top = el("div", { class: "ytt-top" }, el("h1", { class: "ytt-h1", text: "Moje tematy" }));
    host.replaceChildren(top);

    // Najpierw połączenie z kontem Google (oficjalne YouTube Data API).
    let status;
    try {
      status = await bg("status");
    } catch (err) {
      status = { clientId: false, connected: false, error: err.message };
    }
    if (token !== renderToken) return;
    if (!status.connected) {
      host.append(await connectPanel(status));
      return;
    }
    top.append(addForm());
    const { lastReview, newVideos: nv = {} } = await chrome.storage.local.get(["lastReview", "newVideos"]);
    if (token !== renderToken) return;
    newVideos = nv;
    if (topics.length) host.append(reviewBar(lastReview));

    if (!topics.length) {
      host.append(
        el("p", {
          class: "ytt-empty",
          text:
            "Nie masz jeszcze tematów. Wpisz nazwę powyżej, a wtyczka założy dla niego prywatną playlistę na Twoim koncie.",
        })
      );
      return;
    }

    const sections = topics.map((t, i) => topicSection(t, i));
    host.append(...sections);

    await Promise.all(
      topics.map(async (topic, i) => {
        const section = sections[i];
        const grid = section.querySelector(".ytt-grid");
        const count = section.querySelector(".ytt-count");
        try {
          const items = sortItems(await loadPlaylist(topic.playlistId));
          if (token !== renderToken) return;
          const started = items.filter((v) => v.progress > 0 && v.progress < WATCHED).length;
          const left = items.filter((v) => v.progress < WATCHED).length;
          section.dataset.unwatched = String(left);
          count.textContent = items.length
            ? `${left} do obejrzenia${started ? `, ${started} rozpoczęte` : ""}`
            : "";
          if (!items.length) {
            grid.replaceChildren(
              el("div", {
                class: "ytt-muted",
                text:
                  "Pusto. Dodaj film przez „Zapisz” pod wideo i wybierz tę playlistę, albo poczekaj na codzienny przegląd.",
              })
            );
            return;
          }
          const shown = items.slice(0, SHOW_PER_TOPIC).map((v) => videoCard(v, topic.playlistId));
          grid.replaceChildren(...shown);
          if (items.length > SHOW_PER_TOPIC) {
            grid.append(
              el("a", {
                class: "ytt-more",
                href: `/playlist?list=${encodeURIComponent(topic.playlistId)}`,
                text: `Wszystkie (${items.length}) →`,
              })
            );
          }
        } catch (err) {
          if (token !== renderToken) return;
          const msg =
            err.message === "AUTH_REQUIRED"
              ? "Sesja Google wygasła. Odśwież stronę, a wtyczka poprosi o ponowne połączenie."
              : err.message;
          grid.replaceChildren(el("div", { class: "ytt-muted", text: msg }));
        }
      })
    );
  }

  // ---------- Strona filmu: bez automatycznego przejścia do polecanych ----------

  function disableAutoplayOutsidePlaylists() {
    if (!enabled || location.pathname !== "/watch") return;
    if (new URLSearchParams(location.search).has("list")) return; // w temacie autoodtwarzanie przechodzi do następnego filmu z tematu
    const toggle = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');
    if (toggle) toggle.click();
  }

  // ---------- Stan strony ----------

  // Znaczniki stanu na <html>. Atrybuty zamiast klas, bo YouTube przy przejściach
  // między stronami nadpisuje klasy elementu <html>.
  function applyFlags() {
    const html = document.documentElement;
    const isHome = location.pathname === "/" || location.pathname === "";
    if (html.hasAttribute(ON) !== enabled) html.toggleAttribute(ON, enabled);
    if (html.hasAttribute(HOME) !== (enabled && isHome)) html.toggleAttribute(HOME, enabled && isHome);
  }

  function update() {
    applyFlags();
    const isHome = location.pathname === "/" || location.pathname === "";
    if (enabled && isHome) {
      const host = ensureRoot();
      if (host && !host.childElementCount) render();
    }
    setTimeout(disableAutoplayOutsidePlaylists, 1500);
  }

  function onNavigate() {
    if (enabled && (location.pathname === "/" || location.pathname === "")) {
      ensureRoot();
      render(); // przy każdym wejściu na stronę główną świeże dane (postęp oglądania)
    }
    update();
  }

  async function init() {
    const { enabled: en = true } = await chrome.storage.local.get("enabled");
    enabled = en;
    await loadTopics();
    applyFlags();
    // Gdyby YouTube usunął nasze znaczniki z <html>, przywracamy je od razu.
    new MutationObserver(applyFlags).observe(document.documentElement, {
      attributes: true,
      attributeFilter: [ON, HOME],
    });

    window.addEventListener("yt-navigate-finish", onNavigate);
    window.addEventListener("popstate", onNavigate);

    const start = () => {
      onNavigate();
      // YouTube potrafi przebudować kontener strony; sprawdzamy, czy nasz widok nadal jest na miejscu.
      setInterval(() => {
        if (enabled && location.pathname === "/" && (!root || !root.isConnected)) onNavigate();
      }, 1500);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && "enabled" in changes) {
      enabled = changes.enabled.newValue !== false;
      onNavigate();
    }
    if (area === "sync" && "topics" in changes) {
      topics = changes.topics.newValue || [];
      if (enabled && location.pathname === "/") render();
    }
  });

  init();
})();
