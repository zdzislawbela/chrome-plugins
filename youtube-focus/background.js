// Kliknięcie ikony przełącza tryb skupienia w bieżącej karcie.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    const [{ result: isOn }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["focus.js"],
    });
    await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#c00" });
    await chrome.action.setBadgeText({ tabId: tab.id, text: isOn ? "ON" : "" });
  } catch (e) {
    // Strony chrome:// i Chrome Web Store nie pozwalają na skrypty.
    console.warn("YouTube Focus:", e);
  }
});

// Po przeładowaniu strony tryb się wyłącza, więc czyścimy plakietkę.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "loading") chrome.action.setBadgeText({ tabId, text: "" });
});
