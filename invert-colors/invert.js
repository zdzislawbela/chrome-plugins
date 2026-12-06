// Odwraca kolory całej strony, a zdjęcia, wideo i inne media odwraca z powrotem,
// dzięki czemu wyglądają tak jak w oryginale.
(() => {
  // Ramki (np. reklamy, osadzony YouTube) są odwracane z powrotem przez stronę główną,
  // więc wewnątrz nich nic nie robimy, żeby nie odwrócić ich drugi raz.
  if (window.top !== window) return;

  const ROOT = "inv-on";
  const BG = "inv-bg"; // element z obrazkiem tła

  const css = `
    html.${ROOT} {
      filter: invert(1) hue-rotate(180deg) !important;
      background-color: var(--inv-root-bg, #fff) !important;
    }
    /* Media odwracamy z powrotem. Elementów zagnieżdżonych w już odwróconych
       nie ruszamy, żeby nie odwrócić ich dwa razy. */
    html.${ROOT} :is(img, video, canvas, picture, iframe, embed, object, [${BG}]):not(:is(picture, [${BG}]) *) {
      filter: invert(1) hue-rotate(180deg) !important;
    }
    /* Pełny ekran: wideo bez żadnych filtrów. */
    html.${ROOT}:has(:fullscreen) { filter: none !important; }
    html.${ROOT}:has(:fullscreen) :is(img, video, canvas, picture, iframe, embed, object, [${BG}]) {
      filter: none !important;
    }
  `;

  const style = document.createElement("style");
  style.id = "invert-colors-style";
  style.textContent = css;

  // Elementy z obrazkiem w tle (zdjęcia w kafelkach, banery) traktujemy jak zdjęcia.
  function markBackgrounds(root) {
    const els = root.querySelectorAll ? root.querySelectorAll("*") : [];
    for (const el of els) {
      if (el.hasAttribute(BG)) continue;
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg.includes("url(") && !bg.includes("gradient")) {
        const r = el.getBoundingClientRect();
        // Pomijamy drobne ikonki z tła, one mają się odwrócić razem z tekstem.
        if (r.width >= 64 && r.height >= 64) el.setAttribute(BG, "");
      }
    }
  }

  // Strony bez własnego tła mają przezroczyste html i body;
  // ustawiamy białe tło, żeby po odwróceniu było ciemne.
  function fixRootBackground() {
    const html = getComputedStyle(document.documentElement).backgroundColor;
    const body = document.body ? getComputedStyle(document.body).backgroundColor : "";
    const transparent = (c) => !c || c === "transparent" || c === "rgba(0, 0, 0, 0)";
    const bg = !transparent(html) ? html : !transparent(body) ? body : "#fff";
    document.documentElement.style.setProperty("--inv-root-bg", bg);
  }

  let observer = null;
  let pending = false;

  function enable() {
    if (!style.isConnected) (document.head || document.documentElement).append(style);
    document.documentElement.classList.add(ROOT);
    const ready = () => {
      fixRootBackground();
      markBackgrounds(document);
      observer = new MutationObserver((mutations) => {
        if (pending) return;
        pending = true;
        // Grupujemy zmiany, żeby nie spowalniać stron, które ciągle się zmieniają.
        setTimeout(() => {
          pending = false;
          for (const m of mutations) {
            for (const n of m.addedNodes) {
              if (n.nodeType === 1) {
                markBackgrounds(n);
                if (n.parentElement) markBackgrounds(n.parentElement);
              }
            }
          }
        }, 300);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", ready, { once: true });
    } else {
      ready();
    }
  }

  function disable() {
    document.documentElement.classList.remove(ROOT);
    style.remove();
    observer?.disconnect();
    observer = null;
  }

  chrome.storage.local.get("enabled", ({ enabled }) => {
    if (enabled) enable();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !("enabled" in changes)) return;
    changes.enabled.newValue ? enable() : disable();
  });
})();
