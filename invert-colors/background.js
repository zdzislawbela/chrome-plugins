// Jedno globalne ustawienie: włączone lub wyłączone na wszystkich stronach.
async function refreshBadge() {
  const { enabled = false } = await chrome.storage.local.get("enabled");
  await chrome.action.setBadgeBackgroundColor({ color: "#333" });
  await chrome.action.setBadgeText({ text: enabled ? "ON" : "" });
}

chrome.action.onClicked.addListener(async () => {
  const { enabled = false } = await chrome.storage.local.get("enabled");
  await chrome.storage.local.set({ enabled: !enabled });
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(refreshBadge);
chrome.runtime.onInstalled.addListener(refreshBadge);
