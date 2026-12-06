// WP bez reklam
//
// Nie blokuje pobierania reklam, tylko je ukrywa. Dzięki temu skrypty WP widzą,
// że reklamy się załadowały, i nie pokazują planszy "wyłącz adblocka".
//
// Jak WP oznacza miejsca na reklamy: nazwy klas są losowe i zmieniają się przy
// każdym wczytaniu strony, ale każde miejsce na reklamę zawiera zaślepkę, czyli
// szare logo WP: <img role="presentation" class="... max-w-[100px] ...">.
// Po tym wzorze szukamy miejsc na reklamy.
(() => {
  const MARK = "data-wpclean";
  const ROOT = "wpclean-on";

  const css = `
    /* Ukryte miejsce na reklamę: zwinięte do zera, ale nadal w strukturze strony,
       żeby skrypty reklamowe działały dalej i nie wykryły blokady. */
    html.${ROOT} [${MARK}] {
      height: 0 !important;
      min-height: 0 !important;
      max-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      overflow: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Pływający odtwarzacz wideo w rogu ekranu (pojawia się po przewinięciu artykułu,
       puszcza reklamy wideo). Wideo zostaje na swoim miejscu na górze artykułu. */
    html.${ROOT} .wp-player.floating wpp-sticky {
      display: none !important;
    }
    /* Reklama tła strony (tzw. screening): bez obrazka i bez klikalnych boków. */
    html.${ROOT} .wp-fullpage-screening,
    html.${ROOT} body {
      background-image: none !important;
    }
  `;

  const style = document.createElement("style");
  style.id = "wpclean-style";
  style.textContent = css;

  // Domeny serwerów reklamowych: ramka z takim adresem to reklama.
  const AD_HOSTS =
    /doubleclick|googlesyndication|googleadservices|adform|pubmatic|criteo|rubicon|smartadserver|teads|adnxs|indexww|openx|taboola|outbrain|rtbhouse|gemius|ads\.wp\.pl|adv\.wp\.pl/i;

  // Napisy, którymi oznaczone są reklamy w treści.
  const AD_LABEL =
    /^\s*(reklama|sponsorowane|artykuł sponsorowany|materiał (partnera|sponsorowany)|treść sponsorowana)\s*$/i;

  // Te części strony to nawigacja; "Reklama" bywa tam zwykłym linkiem.
  const SAFE_AREAS = "header, footer, nav, #wp-services, #header-menu-tabs, [role=navigation]";

  function mark(el) {
    if (el && !el.hasAttribute(MARK) && el !== document.body && el !== document.documentElement) {
      el.setAttribute(MARK, "");
    }
  }

  function scan(root = document) {
    if (!root.querySelectorAll) return;

    // 1. Miejsca na reklamy z zaślepką w postaci logo WP.
    for (const img of root.querySelectorAll('img[role="presentation"]')) {
      if (/max-w-\[100px\]/.test(img.className) && !img.closest(".wp-image-placeholder")) {
        mark(img.parentElement);
      }
    }

    // 2. Ramki z serwerów reklamowych (widoczne, żeby nie ruszać ukrytych pikseli śledzących).
    for (const f of root.querySelectorAll("iframe")) {
      const src = f.src || "";
      const r = f.getBoundingClientRect();
      if (AD_HOSTS.test(src) && r.width > 20 && r.height > 20) {
        // Ukrywamy najbliższy kontener o podobnym rozmiarze co ramka.
        let box = f;
        while (
          box.parentElement &&
          box.parentElement !== document.body &&
          box.parentElement.getBoundingClientRect().height <= r.height + 80
        ) {
          box = box.parentElement;
        }
        mark(box);
      }
    }

    // 3. Treści podpisane jako reklama lub sponsorowane (kafelki w listach artykułów).
    for (const el of root.querySelectorAll("span, div, p, small, strong")) {
      if (el.children.length || !AD_LABEL.test(el.textContent)) continue;
      if (el.closest(SAFE_AREAS)) continue;
      // Szukamy kafelka: najbliższego przodka, który zawiera link i jest rozsądnej wielkości.
      let box = el.parentElement;
      for (let i = 0; i < 6 && box && box !== document.body; i++) {
        const r = box.getBoundingClientRect();
        if (box.querySelector("a, iframe, img") && r.height > 60 && r.height < 900) break;
        box = box.parentElement;
      }
      if (box && box !== document.body) mark(box);
    }

    // 4. Ukryty pływający odtwarzacz nie powinien grać w tle.
    for (const v of document.querySelectorAll(".wp-player.floating video")) {
      if (!v.paused) v.pause();
    }

    removeAdblockWall();
  }

  // Na wypadek, gdyby WP mimo wszystko pokazał planszę o adblocku.
  function removeAdblockWall() {
    for (const el of document.querySelectorAll("body > div, body > section, body > aside")) {
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" || parseInt(cs.zIndex || "0", 10) < 100) continue;
      if (/adblock|blokuj\w* reklam|wyłącz\w* (adblock|blokowanie)/i.test(el.textContent || "")) {
        el.remove();
        document.documentElement.style.removeProperty("overflow");
        document.body.style.removeProperty("overflow");
        document.documentElement.style.setProperty("overflow", "auto", "important");
        document.body.style.setProperty("overflow", "auto", "important");
      }
    }
  }

  let observer = null;
  let pending = null;

  function enable() {
    if (!style.isConnected) (document.head || document.documentElement).append(style);
    document.documentElement.classList.add(ROOT);
    const start = () => {
      scan();
      observer = new MutationObserver(() => {
        // Zmiany zbieramy i skanujemy co 400 ms, żeby nie spowalniać strony.
        if (pending) return;
        pending = setTimeout(() => {
          pending = null;
          scan();
        }, 400);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }
  }

  function disable() {
    document.documentElement.classList.remove(ROOT);
    style.remove();
    observer?.disconnect();
    observer = null;
  }

  chrome.storage.local.get("enabled", ({ enabled = true }) => {
    if (enabled) enable();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !("enabled" in changes)) return;
    changes.enabled.newValue ? enable() : disable();
  });
})();
