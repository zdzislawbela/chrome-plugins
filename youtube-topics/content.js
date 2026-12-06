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

  // ---------- Most do page.js (operacje na koncie YouTube) ----------

  let seq = 0;
  const pending = new Map();
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.__ytt !== "res") return;
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result);
  });

  function yt(op, args) {
    return new Promise((resolve, reject) => {
      const id = `ytt-${++seq}-${Math.random().toString(36).slice(2)}`;
      pending.set(id, { resolve, reject });
      window.postMessage({ __ytt: "req", id, op, args }, "*");
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error("YouTube nie odpowiedział. Odśwież stronę i spróbuj ponownie."));
        }
      }, 20000);
    });
  }

  // ---------- Dane playlisty ----------

  async function loadPlaylist(playlistId) {
    const res = await fetch(`/playlist?list=${encodeURIComponent(playlistId)}`, {
      credentials: "include",
    });
    const html = await res.text();
    const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    if (!m) throw new Error("Nie udało się odczytać playlisty.");
    const data = JSON.parse(m[1]);
    const items = [];
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (o.playlistVideoRenderer) {
        const v = o.playlistVideoRenderer;
        if (v.videoId && v.isPlayable !== false) {
          const resume = (v.thumbnailOverlays || []).find(
            (x) => x.thumbnailOverlayResumePlaybackRenderer
          );
          items.push({
            videoId: v.videoId,
            setVideoId: v.setVideoId,
            title: text(v.title),
            channel: text(v.shortBylineText),
            length: (v.lengthText && v.lengthText.simpleText) || "",
            progress: resume
              ? resume.thumbnailOverlayResumePlaybackRenderer.percentDurationWatched || 0
              : 0,
          });
        }
        return;
      }
      for (const k in o) walk(o[k]);
    })(data);
    return items;
  }

  function text(t) {
    if (!t) return "";
    if (t.simpleText) return t.simpleText;
    if (t.runs) return t.runs.map((r) => r.text).join("");
    return "";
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
          ({ playlistId } = await yt("create", { title }));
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

  async function render() {
    const host = ensureRoot();
    if (!host) return;
    const token = ++renderToken;
    host.replaceChildren(
      el(
        "div",
        { class: "ytt-top" },
        el("h1", { class: "ytt-h1", text: "Moje tematy" }),
        addForm()
      )
    );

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
          grid.replaceChildren(el("div", { class: "ytt-muted", text: err.message }));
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
