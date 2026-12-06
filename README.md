# Chrome plugins

Małe rozszerzenia do Chrome (Manifest V3), bez zależności i bez wysyłania danych gdziekolwiek.

| Rozszerzenie | Co robi | Skrót |
| --- | --- | --- |
| [YouTube Focus](youtube-focus) | Kliknięcie ikony przyciemnia wszystko poza oglądanym wideo. Drugie kliknięcie albo Esc wyłącza. Działa w bieżącej karcie, na YouTube i innych stronach z wideo. | Alt+Shift+F |
| [PiP Anywhere](pip-anywhere) | Otwiera oglądane wideo w trybie obraz w obrazie (Picture in Picture), także gdy strona to blokuje lub wideo jest w ramce. Drugie kliknięcie zamyka. | Alt+Shift+P |
| [Invert Colors](invert-colors) | Odwraca kolory na wszystkich stronach, zostawiając zdjęcia, wideo i obrazki w tle w oryginale. Włączenie obowiązuje do kolejnego kliknięcia. | Alt+Shift+I |
| [YouTube Tematy](youtube-topics) | Strona główna YouTube pokazuje Twoje tematy zamiast podpowiedzi algorytmu. Każdy temat to prywatna playlista, którą wtyczka zakłada jednym kliknięciem, z opcjonalnym opisem, czego szukać. Rozpoczęte filmy są na górze tematu. Ukrywa też Shorts, polecane obok filmu i ekrany końcowe. Kliknięcie ikony włącza i wyłącza. | – |
| [WP bez reklam](wp-clean) | Ukrywa miejsca na reklamy w serwisach Wirtualnej Polski (wp.pl, money.pl, o2.pl, pudelek.pl i inne). Reklamy się pobierają, ale nie są widoczne, więc strona nie wykrywa adblockera. | – |

## Instalacja

1. Pobierz repozytorium: `git clone https://github.com/zdzislawbela/chrome-plugins.git` albo **Code → Download ZIP**.
2. Otwórz `chrome://extensions` i włącz **Tryb dewelopera** (prawy górny róg).
3. Kliknij **Załaduj rozpakowane** i wybierz folder wybranego rozszerzenia, np. `youtube-focus`.
4. Przypnij ikonę przez ikonę puzzla obok paska adresu.

Skróty klawiszowe zmienisz w `chrome://extensions/shortcuts`.

## Uwagi

- **Invert Colors** traktuje drobne grafiki w tle (poniżej 64 px) jak elementy strony i je odwraca. Na stronach, które już są ciemne, zrobi je jasnymi.
- **YouTube Tematy** korzysta z tych samych wewnętrznych zapytań co strona YouTube, żeby zakładać playlisty i czytać postęp oglądania. Po większych zmianach w YouTube może wymagać poprawek. Poza filmami z tematu wyłącza autoodtwarzanie, żeby po filmie nie startowały polecane.
- **WP bez reklam** nie usuwa reklam wideo przed filmem w odtwarzaczu WP. Opiera się na tym, jak WP oznacza miejsca na reklamy, więc po zmianach na stronach WP może wymagać poprawek.
