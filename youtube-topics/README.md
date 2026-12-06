# YouTube Tematy

Strona główna YouTube pokazuje **Twoje tematy** zamiast podpowiedzi algorytmu. Każdy temat to prywatna playlista na Twoim koncie YouTube. Na górze tematu są filmy, które już zacząłeś, a pod nimi te, których jeszcze nie oglądałeś.

Od wersji 2.0 wtyczka zmienia Twoje konto (zakłada playlisty, dodaje i przestawia filmy) wyłącznie przez **oficjalne YouTube Data API v3**, po zalogowaniu przez Google (OAuth). Nie korzysta z wewnętrznych zapytań strony YouTube.

## Jak to działa w skrócie

```mermaid
flowchart LR
    U([Ty w Chrome]) --> YT[youtube.com<br/>strona główna]
    YT -- content.js<br/>rysuje tematy --> YT
    YT <-- "chrome.runtime<br/>wiadomości" --> BG[background.js<br/>service worker]
    BG -- "token OAuth" --> G[(Google OAuth<br/>accounts.google.com)]
    BG -- "REST + token" --> API[(YouTube Data API v3<br/>googleapis.com)]
    API --> P[(Twoje prywatne<br/>playlisty)]
```

- **content.js** działa na stronach youtube.com. Ukrywa polecane, rysuje tematy na stronie głównej i liczy postęp oglądania.
- **background.js** jako jedyny rozmawia z Google: pobiera token logowania i wysyła zapytania do YouTube Data API.
- Strona YouTube nigdy nie dostaje tokenu. content.js prosi background.js o konkretną operację (np. „dodaj film do playlisty”) i dostaje sam wynik.

## Logowanie (OAuth)

```mermaid
sequenceDiagram
    autonumber
    participant C as content.js (strona YouTube)
    participant B as background.js
    participant G as Google OAuth
    participant A as YouTube Data API
    C->>B: status
    B-->>C: connected: false
    Note over C: panel „Połącz z kontem YouTube”
    C->>B: connect (po kliknięciu)
    B->>G: chrome.identity.launchWebAuthFlow<br/>client_id, scope youtube
    G-->>B: przekierowanie na https://<id>.chromiumapp.org/#access_token=…
    B->>B: token do chrome.storage.session (ok. 1 h)
    C->>B: list / add / create …
    B->>A: zapytanie z nagłówkiem Authorization: Bearer
    A-->>B: dane
    B-->>C: wynik
    Note over B,G: Gdy token wygaśnie, background.js odnawia go po cichu (prompt=none)
```

Token żyje około godziny i trzymany jest tylko w pamięci sesji przeglądarki. Po zamknięciu Chrome trzeba czasem kliknąć „Połącz” jeszcze raz.

## Co się dzieje na stronie głównej

```mermaid
flowchart TD
    S[Wejście na youtube.com] --> E{Wtyczka włączona?<br/>ikona na pasku}
    E -- nie --> N[Zwykły YouTube]
    E -- tak --> H[Ukryj polecane, Shorts,<br/>ekrany końcowe]
    H --> C{Połączono z Google?}
    C -- nie --> P[Panel: wpisz Client ID<br/>albo Połącz z kontem]
    C -- tak --> T[Dla każdego tematu:<br/>list playlisty przez API]
    T --> M[Połącz z lokalnym postępem<br/>oglądania]
    M --> R[Sortuj: rozpoczęte na górze,<br/>potem nieobejrzane]
    R --> V[Pokaż sekcje tematów<br/>+ formularz nowego tematu]
```

## Gdzie są dane

```mermaid
flowchart LR
    subgraph Chrome
      SY[(storage.sync<br/>tematy: nazwa, playlistId, opis<br/>Client ID)]
      LO[(storage.local<br/>postęp oglądania, raport przeglądu,<br/>nowe filmy, włączona / wyłączona)]
      SE[(storage.session<br/>token OAuth)]
    end
    subgraph Konto YouTube
      PL[(prywatne playlisty<br/>= zawartość tematów)]
    end
    SY -. playlistId .-> PL
```

| Dane | Gdzie | Dlaczego tam |
| --- | --- | --- |
| Lista tematów (nazwa, ID playlisty, opis) | `chrome.storage.sync` | Synchronizuje się między Twoimi Chrome’ami |
| Client ID z Google Cloud | `chrome.storage.sync` | To nie jest sekret, wystarczy wpisać raz |
| Postęp oglądania (procent, czas) | `chrome.storage.local` | Oficjalne API nie udostępnia historii oglądania, więc wtyczka liczy to sama z odtwarzacza (max 1000 filmów) |
| Ostatni raport przeglądu i lista „Nowe” | `chrome.storage.local` | Pasek na stronie głównej i licznik na ikonie |
| Token logowania | `chrome.storage.session` | Znika po zamknięciu przeglądarki |
| Filmy w temacie | Playlista na YouTube | Widać je też w aplikacji YouTube na telefonie |

Postęp liczy się tylko z oglądania w tym Chrome. Filmy obejrzane na telefonie nie trafią na górę tematu.

## Codzienny przegląd (zadanie zaplanowane w Claude)

Codziennie rano Claude otwiera YouTube w Twoim Chrome i dokłada nowe filmy do tematów. Robi to przez tę samą wtyczkę, więc też przez oficjalne API.

```mermaid
sequenceDiagram
    autonumber
    participant CL as Claude (zadanie 8:54)
    participant YT as youtube.com + content.js
    participant B as background.js
    participant A as YouTube Data API
    CL->>YT: otwiera stronę główną, czyta sekcje tematów<br/>(nazwa, opis, ile nieobejrzanych)
    loop dla tematu z małą liczbą nieobejrzanych
        CL->>YT: postMessage {__ytt:'req', op:'search', q}
        YT->>B: search
        B->>A: search.list + videos.list
        A-->>CL: kandydaci (długość, wyświetlenia, kanał)
        CL->>CL: wybiera 1–3 pasujące do opisu tematu
        CL->>YT: op 'add' (+ 'moveToTop' dla najlepszego)
        YT->>B: add / moveToTop
        B->>A: playlistItems.insert / update
    end
    CL->>YT: op 'report' {added, skipped, note}
    YT->>B: report
    B->>B: lastReview + newVideos w storage.local,<br/>licznik na ikonie
```

### Jak się dowiesz, co doszło

- **Pasek na stronie głównej**: „Dzisiejszy przegląd (8:56): dodano 3 filmy (Szkolenie: 2, …)”, a w **Szczegółach** tytuły, kanały i powód wyboru.
- Jeśli po 9:30 nie ma dzisiejszego raportu, pasek ma czerwony brzeg i mówi, że przeglądu nie było (Mac uśpiony albo Chrome zamknięty o 8:54).
- **Etykieta „Nowe”** na filmach z przeglądu, dopóki ich nie zaczniesz.
- **Licznik na ikonie wtyczki**: ile nowych filmów czeka (po 14 dniach film przestaje być „nowy”).

Most między stroną a wtyczką to `window.postMessage`. content.js przepuszcza tylko operacje `status`, `list`, `add`, `moveToTop`, `search`, `create`, `report`. Usuwanie filmów i tematów działa tylko po kliknięciu w interfejsie.

## Limity API

YouTube Data API daje projektowi 10 000 jednostek dziennie za darmo.

| Operacja | Koszt | Kiedy |
| --- | --- | --- |
| `playlistItems.list`, `videos.list` | 1 | Każde wejście na stronę główną, po 1–4 na temat |
| `playlists.insert`, `playlistItems.insert/update/delete` | 50 | Nowy temat, dodanie, przesunięcie, usunięcie filmu |
| `search.list` | 100 | Tylko codzienny przegląd |

Dzienny przegląd z kilkoma wyszukiwaniami i kilkunastoma dodaniami zużywa około 1500 jednostek, więc zostaje dużo zapasu.

## Pierwsze uruchomienie

### 1. Projekt w Google Cloud (raz)

1. [console.cloud.google.com](https://console.cloud.google.com) → nowy projekt, np. `youtube-tematy`.
2. **APIs & Services → Library → YouTube Data API v3 → Enable**.
3. **Google Auth Platform → Branding/Audience**: typ **External**, status **Testing**, w **Test users** dodaj swój adres Gmail.
4. **Clients → Create client**:
   - Application type: **Web application**
   - Authorized redirect URI: `https://kgpnihghmbcaepihdcnnnpnfodmfhffk.chromiumapp.org/`
5. Skopiuj **Client ID** (kończy się na `.apps.googleusercontent.com`). Client secret nie jest potrzebny.

Adres przekierowania zależy od ID wtyczki. ID jest stałe (`kgpnihghmbcaepihdcnnnpnfodmfhffk`), bo `manifest.json` zawiera klucz publiczny w polu `key`.

### 2. Wtyczka

1. `chrome://extensions` → **Załaduj rozpakowane** → folder `youtube-topics`.
2. Wejdź na youtube.com, wklej Client ID w panelu i kliknij **Połącz z kontem YouTube**.
3. Google pokaże ostrzeżenie „Google nie zweryfikował tej aplikacji”. To normalne dla projektu w trybie testowym: **Kontynuuj** i zgoda na dostęp do YouTube.
4. Dodaj temat. Wtyczka założy prywatną playlistę o tej nazwie.

## Pliki

| Plik | Rola |
| --- | --- |
| `manifest.json` | Uprawnienia: `storage`, `identity`, dostęp do `googleapis.com`; stały klucz ID |
| `background.js` | Logowanie, wszystkie zapytania do YouTube Data API, przełącznik na ikonie |
| `content.js` | Strona główna z tematami, panel połączenia, śledzenie postępu, most dla codziennego przeglądu |
| `style.css` | Ukrywanie polecanych i wygląd tematów (jasny i ciemny motyw) |
