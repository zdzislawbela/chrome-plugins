// Kliknięcie ikony: otwiera lub zamyka obraz w obrazie dla wideo w bieżącej karcie.
// Skrypt trafia do wszystkich ramek, bo wideo bywa osadzone w iframe (np. YouTube na blogu).
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["pip.js"],
    });
  } catch (e) {
    console.warn("PiP Anywhere:", e);
  }
});
