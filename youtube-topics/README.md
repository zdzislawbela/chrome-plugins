# YouTube Topics (YouTube Tematy)

The YouTube home page shows **your topics** instead of the recommendation algorithm. Each topic is a private playlist on your YouTube account. Videos you have already started are at the top of a topic, followed by the ones you have not watched yet.

Since version 2.0 the extension changes your account (creates playlists, adds and reorders videos) only through the official **YouTube Data API v3**, after you sign in with Google (OAuth). It does not use YouTube's internal web requests.

The extension's interface is in Polish.

## How it works

```mermaid
flowchart LR
    U([You in Chrome]) --> YT[youtube.com<br/>home page]
    YT -- content.js<br/>draws topics --> YT
    YT <-- "chrome.runtime<br/>messages" --> BG[background.js<br/>service worker]
    BG -- "OAuth token" --> G[(Google OAuth<br/>accounts.google.com)]
    BG -- "REST + token" --> API[(YouTube Data API v3<br/>googleapis.com)]
    API --> P[(Your private<br/>playlists)]
```

- **content.js** runs on youtube.com. It hides recommendations, draws the topics on the home page and records watch progress.
- **background.js** is the only part that talks to Google: it gets the sign-in token and sends requests to the YouTube Data API.
- The YouTube page never sees the token. content.js asks background.js for a specific operation (e.g. "add this video to the playlist") and gets back only the result.

## Sign-in (OAuth)

```mermaid
sequenceDiagram
    autonumber
    participant C as content.js (YouTube page)
    participant B as background.js
    participant G as Google OAuth
    participant A as YouTube Data API
    C->>B: status
    B-->>C: connected: false
    Note over C: "Connect YouTube account" panel
    C->>B: connect (after the click)
    B->>G: chrome.identity.launchWebAuthFlow<br/>client_id, scope youtube
    G-->>B: redirect to https://<id>.chromiumapp.org/#access_token=…
    B->>B: token in chrome.storage.session (about 1 h)
    C->>B: list / add / create …
    B->>A: request with Authorization: Bearer header
    A-->>B: data
    B-->>C: result
    Note over B,G: When the token expires, background.js renews it silently (prompt=none)
```

The token lives for about an hour and is kept only in the browser's session storage. After Chrome restarts you may need to click "Connect" again.

## What happens on the home page

```mermaid
flowchart TD
    S[Open youtube.com] --> E{Extension on?<br/>toolbar icon}
    E -- no --> N[Regular YouTube]
    E -- yes --> H[Hide recommendations, Shorts,<br/>end screens]
    H --> C{Connected to Google?}
    C -- no --> P[Panel: enter Client ID<br/>or Connect account]
    C -- yes --> R0[Daily review bar]
    R0 --> T[For each topic:<br/>list the playlist via the API]
    T --> M[Merge with local<br/>watch progress]
    M --> R[Sort: started first,<br/>then unwatched]
    R --> V[Show topic sections<br/>+ new topic form]
```

## Where the data lives

```mermaid
flowchart LR
    subgraph Chrome
      SY[(storage.sync<br/>topics: name, playlistId, description<br/>Client ID)]
      LO[(storage.local<br/>watch progress, review report,<br/>new videos, on / off)]
      SE[(storage.session<br/>OAuth token)]
    end
    subgraph YouTube account
      PL[(private playlists<br/>= topic contents)]
    end
    SY -. playlistId .-> PL
```

| Data | Where | Why there |
| --- | --- | --- |
| Topic list (name, playlist ID, description) | `chrome.storage.sync` | Syncs across your Chrome installs |
| Client ID from Google Cloud | `chrome.storage.sync` | Not a secret; enter it once |
| Watch progress (percent, time) | `chrome.storage.local` | The official API does not expose watch history, so the extension measures it from the player (up to 1000 videos) |
| Last review report and the "New" list | `chrome.storage.local` | Review bar on the home page and the icon counter |
| Sign-in token | `chrome.storage.session` | Cleared when the browser closes |
| Videos in a topic | YouTube playlist | Also visible in the YouTube app on your phone |

Progress counts only what you watch in this Chrome. Videos watched on a phone do not move to the top of a topic.

Turning the extension off or removing it does not delete anything: the topics stay as ordinary private playlists under **You → Playlists**.

## Daily review (scheduled Claude task)

Every morning at 8:54 Claude opens YouTube in your Chrome and adds new videos to the topics. It goes through the same extension, so it also uses only the official API.

```mermaid
sequenceDiagram
    autonumber
    participant CL as Claude (task at 8:54)
    participant YT as youtube.com + content.js
    participant B as background.js
    participant A as YouTube Data API
    CL->>YT: opens the home page, reads the topic sections<br/>(name, description, unwatched count)
    loop for each topic with few unwatched videos
        CL->>YT: postMessage {__ytt:'req', op:'search', q}
        YT->>B: search
        B->>A: search.list + videos.list
        A-->>CL: candidates (length, views, channel)
        CL->>CL: picks 1–3 that match the topic description
        CL->>YT: op 'add' (+ 'moveToTop' for the best one)
        YT->>B: add / moveToTop
        B->>A: playlistItems.insert / update
    end
    CL->>YT: op 'report' {added, skipped, note}
    YT->>B: report
    B->>B: lastReview + newVideos in storage.local,<br/>counter on the icon
```

The bridge between the page and the extension is `window.postMessage`. content.js lets through only `status`, `list`, `add`, `moveToTop`, `search`, `create` and `report`. Removing videos and topics works only by clicking in the interface.

### How you find out what was added

- **Bar on the home page**: "Today's review (8:56): added 3 videos (Szkolenie: 2, …)", with titles, channels and the reason for each pick under **Details**.
- If there is no report for today by 9:30, the bar gets a red edge and says the review did not run (Mac asleep or Chrome closed at 8:54).
- **"New" label** on videos from the review until you start them.
- **Counter on the extension icon**: how many new videos are waiting (a video stops being "new" after 14 days).

## API quota

The YouTube Data API gives a project 10,000 units a day for free.

| Operation | Cost | When |
| --- | --- | --- |
| `playlistItems.list`, `videos.list` | 1 | Every home page visit, 1–4 per topic |
| `playlists.insert`, `playlistItems.insert/update/delete` | 50 | New topic, adding, moving or removing a video |
| `search.list` | 100 | Daily review only |

A daily review with a few searches and a dozen additions uses about 1,500 units, so there is plenty of headroom.

## First run

### 1. Google Cloud project (once)

1. [console.cloud.google.com](https://console.cloud.google.com) → new project, e.g. `youtube-tematy`.
2. **APIs & Services → Library → YouTube Data API v3 → Enable**.
3. **Google Auth Platform → Branding/Audience**: type **External**, status **Testing**; add your Gmail address under **Test users**.
4. **Clients → Create client**:
   - Application type: **Web application**
   - Authorized redirect URI: `https://kgpnihghmbcaepihdcnnnpnfodmfhffk.chromiumapp.org/`
5. Copy the **Client ID** (it ends with `.apps.googleusercontent.com`). The client secret is not needed.

The redirect URI depends on the extension ID. The ID is fixed (`kgpnihghmbcaepihdcnnnpnfodmfhffk`) because `manifest.json` contains a public key in the `key` field.

### 2. Extension

1. `chrome://extensions` → **Load unpacked** → the `youtube-topics` folder.
2. Open youtube.com, paste the Client ID into the panel and click **Połącz z kontem YouTube** (Connect YouTube account).
3. Google shows "Google hasn't verified this app". This is expected for a project in Testing mode: **Continue** and allow access to YouTube.
4. Add a topic. The extension creates a private playlist with that name, or you can paste a link to an existing playlist.

## Files

| File | Role |
| --- | --- |
| `manifest.json` | Permissions: `storage`, `identity`, access to `googleapis.com`; fixed ID key |
| `background.js` | Sign-in, all YouTube Data API requests, review report, icon toggle and counter |
| `content.js` | Home page with topics, connect panel, progress tracking, bridge for the daily review |
| `style.css` | Hiding recommendations and the topic layout (light and dark theme) |
