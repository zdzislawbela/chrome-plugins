// Przełącza tryb skupienia: wszystko poza odtwarzaczem jest przyciemnione.
// Zwraca true, gdy tryb jest włączony.
(() => {
  const STATE = "__ytFocus";

  if (window[STATE]) {
    window[STATE].stop();
    return false;
  }

  const DIM = "rgba(0, 0, 0, 0.94)";

  // Ramka z ogromnym cieniem: wycina "dziurę" w miejscu wideo,
  // a resztę strony zasłania. Kliknięcia przechodzą przez nią do odtwarzacza.
  const hole = document.createElement("div");
  hole.id = "yt-focus-hole";
  Object.assign(hole.style, {
    position: "fixed",
    zIndex: "2147483646",
    pointerEvents: "none",
    boxShadow: `0 0 0 200vmax ${DIM}`,
    borderRadius: "12px",
    transition: "top .15s, left .15s, width .15s, height .15s",
  });

  // Gdy na ekranie nie ma wideo, przyciemniamy całość.
  const full = document.createElement("div");
  full.id = "yt-focus-full";
  Object.assign(full.style, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483646",
    pointerEvents: "none",
    background: DIM,
    display: "none",
  });

  document.documentElement.append(hole, full);

  // Ukrywamy też pasek przewijania, żeby nic nie odciągało uwagi.
  const style = document.createElement("style");
  style.id = "yt-focus-style";
  style.textContent = `
    html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; }
    html, body { scrollbar-width: none !important; }
  `;
  document.documentElement.append(style);

  function findTarget() {
    // YouTube: cały odtwarzacz (z paskiem kontrolek).
    const yt = document.querySelector("#movie_player");
    if (yt && yt.getBoundingClientRect().width > 0) return yt;

    // Inne strony: największe widoczne wideo, preferując odtwarzane.
    const videos = [...document.querySelectorAll("video")]
      .map((v) => ({ v, r: v.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 50 && r.height > 50);
    if (!videos.length) return null;
    videos.sort(
      (a, b) =>
        (b.v.paused ? 0 : 1) - (a.v.paused ? 0 : 1) ||
        b.r.width * b.r.height - a.r.width * a.r.height
    );
    return videos[0].v;
  }

  let raf = 0;
  function tick() {
    const target = document.fullscreenElement ? null : findTarget();
    if (target) {
      const r = target.getBoundingClientRect();
      hole.style.display = "block";
      full.style.display = "none";
      hole.style.top = `${r.top}px`;
      hole.style.left = `${r.left}px`;
      hole.style.width = `${r.width}px`;
      hole.style.height = `${r.height}px`;
    } else if (document.fullscreenElement) {
      // W pełnym ekranie wideo i tak zakrywa wszystko.
      hole.style.display = "none";
      full.style.display = "none";
    } else {
      hole.style.display = "none";
      full.style.display = "block";
    }
    raf = requestAnimationFrame(tick);
  }
  tick();

  // Esc wyłącza tryb (poza pełnym ekranem, gdzie Esc wychodzi z pełnego ekranu).
  function onKey(e) {
    if (e.key === "Escape" && !document.fullscreenElement) window[STATE]?.stop();
  }
  document.addEventListener("keydown", onKey, true);

  window[STATE] = {
    stop() {
      cancelAnimationFrame(raf);
      hole.remove();
      full.remove();
      style.remove();
      document.removeEventListener("keydown", onKey, true);
      delete window[STATE];
    },
  };

  return true;
})();
