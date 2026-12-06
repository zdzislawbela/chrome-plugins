// Uruchamiany w każdej ramce karty. Działa tylko w ramce, która ma wideo.
(async () => {
  // Jeśli obraz w obrazie już działa, zamykamy go.
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture().catch(() => {});
    return;
  }

  const videos = [...document.querySelectorAll("video")].filter(
    (v) => v.readyState > 0 && v.getBoundingClientRect().width > 0
  );
  if (!videos.length) return;

  // Wybór: odtwarzane przed wstrzymanymi, potem największe na ekranie.
  const area = (v) => {
    const r = v.getBoundingClientRect();
    return r.width * r.height;
  };
  videos.sort(
    (a, b) => (b.paused ? 0 : 1) - (a.paused ? 0 : 1) || area(b) - area(a)
  );
  const video = videos[0];

  // Niektóre strony blokują PiP tym atrybutem; zdejmujemy go.
  video.removeAttribute("disablePictureInPicture");
  video.disablePictureInPicture = false;

  try {
    await video.requestPictureInPicture();
  } catch (e) {
    console.warn("PiP Anywhere:", e);
  }
})();
