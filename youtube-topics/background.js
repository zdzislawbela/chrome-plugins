// Domyślnie włączona. Kliknięcie ikony przełącza między tematami a zwykłym YouTube.
async function refreshBadge() {
  const { enabled = true } = await chrome.storage.local.get("enabled");
  await chrome.action.setBadgeBackgroundColor({ color: "#c00" });
  await chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
}

chrome.action.onClicked.addListener(async () => {
  const { enabled = true } = await chrome.storage.local.get("enabled");
  await chrome.storage.local.set({ enabled: !enabled });
  await refreshBadge();
});

chrome.runtime.onInstalled.addListener(refreshBadge);
chrome.runtime.onStartup.addListener(refreshBadge);
