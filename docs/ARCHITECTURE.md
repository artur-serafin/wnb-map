# ARCHITECTURE: mapa przejazdu rolkowego

Stan na 2026-11-29. Opisuje aktualną implementację i przepływy danych. Decyzje i ich uzasadnienia: `DECISIONS.md`.

## 1. Przegląd

Bezstanowe, darmowe rozwiązanie bez bazy danych: telefon Organizatora wysyła pozycję na zwykły hosting, hosting zapisuje ją do małego pliku JSON, a przeglądarki Uczestników odpytują ten plik i rysują wszystko na mapie.

```mermaid
flowchart LR
  subgraph Organizator
    T[Traccar Client<br/>iPhone, w tle]
    U[Strona upload<br/>GPX + poi.json]
    E[Edytor trasy<br/>lokalny GPX + jawny zapis]
  end
  subgraph "Hosting OVH Personal (Apache + PHP)"
    I[ingest-SEKRET.php]
    L[(live/latest.json)]
    D[(data/WnB.gpx<br/>data/poi.json)]
    H[(gpx-history/*.gpx<br/>routes.json)]
    S[index.php + index.html + config.js + lang/*.json]
    UP[upload-SEKRET.php]
    RE[editor-SEKRET.php]
  end
  subgraph Uczestnik
    B[Przeglądarka mobilna]
  end
  T -- "HTTPS POST co ~25 m ruchu" --> I --> L
  U --> UP --> D
  UP --> H
  E --> RE
  RE --> D
  B -- "co 8 s" --> L
  B -- "raz przy otwarciu" --> D
  B --> S
  B -. "kafelki map" .-> OSM[(OpenStreetMap)]
  B -. "Leaflet" .-> CDN[(cdnjs)]
```

Cechy: brak logowania Uczestników, brak bazy danych, pozycje Uczestników nigdzie nie są wysyłane ani zapisywane, jedyne dane „na żywo" to jeden plik `latest.json`.

## 2. Komponenty

| Komponent | Technologia | Rola |
|---|---|---|
| Traccar Client | aplikacja iOS (darmowa) | wysyła pozycję WnB w tle: High, Distance 25 m, bufor offline, heartbeat co ok. 5 min na postoju |
| `ingest-<sekret>.php` | PHP | przyjmuje POST, waliduje pozycję i prędkość, aktualizuje `live/latest.json` |
| `live/latest.json` | plik statyczny | bieżąca pozycja i ogon 120 s |
| `upload-<sekret>.php` | PHP | formularz wgrywania, usuwania i archiwizacji trasy/POI |
| `update-<sekret>.php` | PHP | opcjonalny endpoint trybu edycji: verify/save POI, walidacja i atomowa podmiana |
| `data/WnB.gpx`, `data/poi.json` | pliki statyczne | bieżąca trasa i punkty |
| `gpx-history/*.gpx`, `gpx-history/routes.json` | pliki statyczne | archiwum tras i indeks JSON z nazwą oraz długością |
| `index.php` | PHP | generuje `<title>` i metadane social media na podstawie URL-u oraz GPX |
| `index.html` + `config.js` + `lang/*.json` | HTML/JS, Leaflet 1.9.4 | szablon widoku mapy, konfiguracja i teksty |
| `route-core.js` | JavaScript bez zewnętrznych zależności | wspólne parsowanie, walidacja i obliczenia GPX; serializacja GPX |
| `map-theme.css`, `map-icons.js` | CSS/JavaScript | wspólne tokeny wizualne i grafiki POI dla mapy publicznej i edytora |
| `editor.js`, `editor.css` | JavaScript/CSS, Leaflet 1.9.4 | lokalna edycja trasy, import/eksport GPX i jawny zapis |
| `editor-<sekret>.php` (wzorzec `server/editor-ZMIEN-MNIE.php`) | PHP | widok edytora, weryfikacja sekretu, zapis/usunięcie tylko `WnB.gpx` |
| `.htaccess` | Apache | routing strony do `index.php`, brak listingu, blokada plików roboczych, `nosniff`, `no-cache` dla `latest.json` |
| Hosting | OVH Personal (Apache, PHP 8.5, FTP, SSL) | bez CDN, bez procesów w tle |

Zewnętrzne zależności: kafelki OpenStreetMap (bez gwarancji dostępności, wymagany Referer i atrybucja), cdnjs (Leaflet), MapMyRun (tylko do rysowania trasy), aplikacja Traccar Client.

## 3. Przepływy danych

**Pozycja WnB.** Traccar wysyła POST (`id, lat, lon, timestamp, accuracy, speed [węzły], altitude, batt…`). `ingest`: przyjmuje tylko POST i treść do 4 KB; ignoruje (odpowiada 200) żądania bez poprawnej pozycji, z czasem z przyszłości (> 300 s) lub starszym niż doba; przyjmuje tylko punkty nowsze od ostatniego; dopisuje punkt do ogona i przycina go do 120 s liczonych **od ostatniego punktu** (max 80 punktów); zapisuje przy każdym punkcie współrzędne, czas i prędkość Traccar przeliczoną z węzłów na km/h; starszy format ogona bez czwartego pola jest obsługiwany jako brak prędkości. Zapis jest atomowy (plik tymczasowy + `rename`, blokada `flock`); przy błędzie zapisu zwraca 500, żeby aplikacja ponowiła wysyłkę z bufora. Poziom baterii nie jest publikowany.

```json
{"last":{"lat":52.209466,"lon":21.020395,"ts":1794776711,"acc":14,"speed_kmh":5.0},
 "tail":[[52.208602,21.01436,1794776594,4.8], …]}
```

**Strona w trybie normalnym.** Po otwarciu: język, trasa (`data/WnB.gpx`, pierwszy `trk`, kolejne identyczne punkty pomijane) i punkty POI niezależnie od obecności trasy. Startuje lokalizacja Uczestnika. Potem co 8 s pobranie `latest.json` (`?t=…`, `cache: no-store`); wiek pozycji liczony względem czasu serwera z nagłówka `Date`, a nie zegara telefonu. Pojedynczy błąd pobrania jest ignorowany, komunikat o braku połączenia po 2 z rzędu.

**Trasa i POI.** `upload` waliduje plik przed zapisem (poprawny XML, `trk` z ≥ 2 różnymi punktami, współrzędne, ≤ 5000 punktów, ≤ 2 MB, brak DOCTYPE/ENTITY; POI: lista, znany typ, pozycja, opcjonalny `km`), kopiuje poprzednią wersję do `.prev` i podmienia plik atomowo. Zapisanie samego POI zastępuje tylko `poi.json` i zostawia GPX. Zapisanie GPX zastępuje trasę i usuwa dotychczasowe POI, ponieważ stare punkty mogą nie odpowiadać nowej mapie. Usunięcie usuwa oba pliki. Brak pliku trasy (404) jest stanem celowym: mapa nadal może pokazywać POI, bez kilometra trasy i ETA.

**Historia tras.** Akcja archiwizacji odczytuje z bieżącego GPX tytuł i długość, po czym przenosi plik bez zmiany jego zawartości do `gpx-history/`. Dopisuje do `routes.json` wpis z samą nazwą pliku, tytułem i długością w kilometrach; klient zna folder historii, a nazwa pliku jest jego stałym identyfikatorem. Indeks jest listą obiektów JSON, więc można rozszerzać wpisy o kolejne pola; przy archiwizacji istniejące pola są zachowywane. Nowa nazwa ma postać `route<N>.gpx`, gdzie `N` jest o jeden większe od najwyższego numeru znalezionego w nazwach plików GPX i wpisach indeksu (dla pustej historii zaczyna od `route1.gpx`). Daty z GPX nie są brane pod uwagę. Dzięki temu naturalne sortowanie nazw plików malejąco wyświetla najnowszą trasę jako pierwszą. POI są usuwane tak jak przy zwykłym usunięciu, czyli zachowywane w `.prev`. Pliki GPX w historii pozostają dostępne pod ich publicznymi ścieżkami HTTP.

Do początkowego zbudowania lub odtworzenia indeksu z plików GPX służy tymczasowy `gpx-history/generate-routes-<sekret>.php`. Po sprawdzeniu wszystkich plików atomowo zastępuje `routes.json`; błąd walidacji nie zmienia istniejącego indeksu. Skrypt należy usunąć po użyciu.

Widok historii jest częścią `index.html`; `?history=list` otwiera listę, a `?history=<nazwa-pliku.gpx>` bezpośredni podgląd trasy. Lista sortuje nazwy plików malejąco, z naturalnym sortowaniem liczb, filtruje po nazwie podczas wpisywania i zachowuje wyszukiwanie w adresie. Powrót z podglądu przywraca frazę i pozycję listy. Samą listę przewija osobny obszar poniżej wyszukiwarki, bez widocznego paska przewijania; nagłówek, nawigacja i wyszukiwarka pozostają przyklejone do miejsca. Historia nie pobiera bieżącej trasy, POI ani `latest.json`: lista pokazuje samą mapę Warszawy, a podgląd rysuje wyłącznie archiwalny GPX. Lokalizacja Użytkownika jest uruchamiana automatycznie tylko w podglądzie, a przycisk lokalizacji WnB jest tam ukryty.

Apache kieruje stronę główną i bezpośrednie żądania `index.html` do `index.php`. PHP wybiera tytuł dla strony głównej, listy historii lub wskazanej trasy historycznej, a następnie wstawia go do `<title>`, `og:title` i `twitter:title` w szablonie HTML. Widoki i ich logika nadal działają po stronie przeglądarki.

## 4. Logika po stronie przeglądarki

`index.html` obsługuje widoki mapy i ich interakcje. Wspólne operacje GPX znajdują się w
`route-core.js`: odczyt pierwszego śladu `<trk>`, walidacja współrzędnych, pomijanie kolejnych
identycznych punktów, ograniczenie do 2 MB i 5000 punktów, odrzucanie DOCTYPE/ENTITY, długość i kilometraż narastający, generowanie GPX oraz bezpieczna nazwa
pobieranego pliku. Moduł nie zależy od Leaflet; strona publiczna korzysta z jego funkcji przy
wczytywaniu trasy i obliczaniu odległości.

Widok edytora jest osobną stroną PHP, ale używa tego samego rdzenia GPX, konfiguracji,
języków, tokenów stylu i grafiki POI. Nie uruchamia odświeżania pozycji WnB ani lokalizacji
Użytkownika. Punkty POI są pobierane i wyświetlane tylko do odczytu. Edycje, import lokalnego
pliku i pobieranie GPX nie wysyłają zmian na serwer. Dopiero jawna akcja zapisu wysyła GPX do
sekretnego endpointu; endpoint waliduje trasę, tworzy `WnB.gpx.prev` i atomowo zastępuje
`WnB.gpx`, nie zmieniając `poi.json`. Zapis pustej trasy usuwa wyłącznie `WnB.gpx` i zachowuje
jej kopię `.prev`.

- **Stany WnB** (czas od ostatniej pozycji): do 15 s prędkość; powyżej dopisek „X temu"; po 90 s (jechał) „Prawdopodobny postój"; po 480 s znacznik i kropka przycisku WnB są szare z takim samym ciemnym obrysem, bez stałego statusu, a dymek znacznika pokazuje wiek pozycji; kliknięcie przycisku centruje mapę na ostatnim punkcie i pokazuje status tymczasowy; po 900 s znacznik znika, a kropka przycisku pozostaje szara z kropkowanym obrysem, kliknięcie nie centruje mapy. Przycisk zachowuje wygląd pozostałych przycisków. „Postój" = ostatnia prędkość < 2 km/h lub jej brak (heartbeat). Progi i zachowanie znacznika pozostają w `config.js`; po 900 s nie wyświetla się osobny status „Udostępnianie zakończone".
- **Komunikacja stanów trasy i WnB** (niezależna od POI): bez trasy i znacznika pojawia się półprzezroczysta plansza z informacją o publikacji i stałym terminie startu; z samą trasą tytuł informuje o najbliższej planowanej trasie; bez trasy, ale ze znacznikiem tytuł zachęca do dołączenia; z trasą i znacznikiem tytuł ma formę „Dołącz do nas: {tytuł} – {długość}”. Plansza jest ukryta w trybie edycji POI.
- **Historia tras.** Zachęta do listy jest dostępna z planszy bez zaplanowanej trasy i z menu. W trybie listy mapę zakrywa półprzezroczysta, przewijalna lista; narzędzia mapy są ukryte. W podglądzie widoczne są zoom, dopasowanie trasy i lokalizacja Użytkownika, bez elementów bieżącego przejazdu, WnB i POI. Historia nie wymaga wirtualizacji dla kilkuset wpisów.
- **Splash screen.** Dla `SPLASH_INTERVAL_MINUTES: 5` splash nie powtarza się wewnątrz tej samej sesji przeglądarki przez 5 minut. `0` oznacza pokazanie przy każdym wejściu/odświeżeniu, a `infinity` oznacza najwyżej jeden pokaz w każdej sesji karty. Licznik jest zapisywany w `sessionStorage`.
- **Pobieranie GPX.** Przy dostępnej trasie pierwszy przycisk narzędzi mapy pobiera bieżący GPX. Nazwa proponowana przez przeglądarkę jest oparta na tytule trasy, spacje zamieniają się na myślniki, a końcówka `.gpx` jest dopisana raz.
- **Statusy** są dodawane do wspólnego stosu pod nagłówkiem. Statusy istniejące są stałe, poza potwierdzeniem zapisu POI i informacjami z kliknięcia nieaktywnego przycisku WnB, które są tymczasowe. Identyczny status tymczasowy resetuje licznik, zamiast tworzyć duplikat. Wszystkie statusy zanikają/pokazują się z czasem `STATUS_FADE_MS`; widoczność tymczasowa jest sterowana przez `STATUS_TEMPORARY_MS`.
- **Postęp WnB na trasie (km).** Dla każdego punktu ogona wyznaczane są kandydackie miejsca trasy w promieniu 200 m (po jednym na odrębny fragment, różnica > 150 m). Wybór rozstrzyga ścieżka o minimalnym koszcie (algorytm Viterbiego): odległość od trasy + zgodność przyrostu km z faktycznie przebytą drogą + zgodność kierunku jazdy z kierunkiem odcinka. To rozstrzyga trzy skrzyżowania trasy i start = meta.
- **ETA.** Cele to POI z `km` oraz meta. Tryb `loc` liczy prędkość jako długość drogi z ogona / czas. Tryb `vel` liczy średnią ważoną czasem prędkości Traccar zapisanych przy wszystkich punktach ogona. Gdy w trybie `vel` nie ma żadnej poprawnej prędkości, ETA nie jest pokazywane. W trybie `loc` potrzebne jest co najmniej 30 s ogona. Wartości w trybie `vel` są ograniczane do `ETA_MAX_SPEED_KMH`. Stany: „WnB jest tutaj" (≤ 100 m od punktu i stoi), „WnB stoi", brak etykiety, dopóki ogon nie wyjedzie poza kilometr ostatniego punktu. Etykieta ETA jest trwałym tooltipem Leaflet, więc pozostaje widoczna po kliknięciu trasy lub POI. W trybie edycji POI wszystkie etykiety ETA są wyłączone.
- **Znaczniki POI.** Kółko z ikoną leży obok punktu, a ogon wskazuje dokładne współrzędne. Kierunek wybierany spośród 16 tak, by kółko było jak najdalej od trasy (przeliczany przy każdym przybliżeniu).
- **Kilometr po dotknięciu trasy.** Najbliższe odcinki w pikselach (22 px); trafienia liczone jako różne miejsca dopiero gdy dzielą je ≥ 4 promienie dotknięcia (min. 150 m), dzięki czemu zakręty nie dają dwóch wartości, a prawdziwe skrzyżowania tak.
- **Strzałki kierunku** co 110 px wzdłuż trasy (rysowane tylko w okolicy widoku), start i meta jako osobne znaczniki.
- **Poświata** przy brzegu ekranu w stronę WnB, gdy jego znacznika nie widać.
- **Pozycja Uczestnika:** `watchPosition` (wysoka dokładność), niebieska kropka z kołem dokładności. **Kierunek:** w ruchu (≥ 1,5 m/s) z GPS, po zatrzymaniu (po 3 s) z kompasu telefonu (iPhone: `webkitCompassHeading` po zgodzie, Android: czujnik absolutny), z poprawką deklinacji (config).
- **Języki:** PL i EN z plików `lang/*.json`, wybór z ustawień telefonu i w menu (hamburger), tam też informacja o prywatności.

## 5. Bezpieczeństwo i prywatność

| Zagrożenie | Zabezpieczenie |
|---|---|
| Obca osoba wysyła fałszywą pozycję | adres `ingest` zawiera sekret (≥ 24 znaki); wymiana sekretu opisana w `RUNBOOK.md` |
| Obca osoba podmienia trasę | adres `upload` zawiera sekret; jedna kopia `.prev`; walidacja wgrywanych plików |
| Obca osoba zapisuje trasę z edytora | sekret w nazwie endpointu edytora; każda operacja POST ponownie weryfikuje sekret stałoczasowo; serwer akceptuje tylko poprawny GPX |
| Złośliwy lub uszkodzony plik | limity rozmiaru, walidacja XML/JSON, odrzucenie DOCTYPE/ENTITY, zapis tylko pod stałymi nazwami, atomowa podmiana, wszystkie wyjścia escapowane |
| Wyciek sekretu przez nagłówek Referer | strona `upload`: `Referrer-Policy: no-referrer`, `noindex` |
| Pliki robocze i logi dostępne z internetu | `.htaccess` blokuje `*.lock, *.tmp, *.log, *.prev`, wyłączony listing katalogów |
| Sekret w publicznym repozytorium | w repozytorium tylko wzorce `ingest-ZMIEN-MNIE.php` i `upload-ZMIEN-MNIE.php` |
| Ograniczenie 1000 czytelników | `latest.json` jest statyczne i ma 80 punktów ogona, ale brak CDN/edge cache; każdy czytelnik odpytuje plik co około 8 s |
| Ograniczenie fałszywego ingest | współrzędne i timestamp są walidowane, prędkość i ogon są ograniczone rozmiarem; brak per-device, podpisu ani limitu częstotliwości |
| Ograniczenie obciążenia PHP administracyjnego | endpointy mają sekret, limity wielkości i atomową podmianę; upload/archive nie mają wspólnego locka ani limitu historii |

Prywatność: pozycja Uczestnika nie opuszcza jego telefonu. Strona nie ustawia ograniczeń Referer (wymaga tego OSM). Zewnętrzne serwery (OSM, cdnjs) widzą adres IP i oglądany fragment mapy. Serwer zapisuje standardowe logi dostępu (informacja w menu strony).

## 6. Wydajność i testy (OVH Personal)

| Test | Wynik |
|---|---|
| 150–200 jednoczesnych odczytów `latest.json` co ok. 8 s + zapisy co 5 s, 6 min | 0 błędów HTTP, p95 odczytu 53 ms, zapisu 77 ms, max 176 ms; 1 niepoprawny odczyt na 6898 (obsłużony tolerancją błędu na stronie) |
| 400 wejść na stronę (200 w 20 s + 200 jednocześnie) | 0 błędów, p95 187 ms, max 364 ms |
| Traccar Client w terenie (2 h 14 min, 614 punktów) | co 6–8 s w jeździe, opóźnienie ≤ 5 s, dokładność 6–14 m, ok. 7 pp baterii na godzinę |

Rozmiary: `latest.json` ok. 2 KB, jedno wejście na stronę ok. 45 KB z serwera (Leaflet i kafelki z innych serwerów).

Aktualne optymalizacje klienta:

- geometrię trasy w pikselach buforuje się dla bieżącego zoomu i odświeża po zmianie zoomu lub trasy,
- linie i kropki kilometra w edytorze są aktualizowane inkrementalnie, bez przebudowy wszystkich POI przy każdym zdarzeniu drag,
- treści dymków i statusów są ustawiane ponownie tylko, gdy różnią się od poprzedniej wartości,
- trwała etykieta ETA nie jest przebudowywana przy każdym kliknięciu trasy lub POI,
- martwy kod i tymczasowy cache poprzedniej etykiety ETA zostały usunięte.

## 7. Struktura repozytorium i wdrożenie

```
docs/     dokumenty
site/     kopia 1:1 do katalogu głównego strony (index.php, index.html, config.js, .htaccess, lang/, data/)
server/   wzorce skryptów PHP (bez sekretów)
tools/    testy i symulator (k6)
```

Wdrożenie ręczne przez FTP (prawdziwe skrypty z sekretem w nazwie istnieją tylko na serwerze). Środowisko testowe: folder `wnb`. Docelowy adres: do wyboru na końcu prac.

## 8. Ograniczenia i ryzyka

- Kafelki OSM nie mają gwarancji dostępności i mogą zostać zablokowane (zmiana `TILE_URL`; PMTiles na OVH sprawdzone jako możliwa alternatywa, nieużywane).
- Na postoju pozycja WnB odświeża się co ok. 5 minut (heartbeat Traccar), więc „Postój" opiera się na ostatniej prędkości.
- ETA jest szacunkiem: nie uwzględnia świateł, postojów i zdarzeń.
- Kierunek z kompasu zależy od telefonu i kalibracji; iPhone wymaga zgody po dotknięciu; sprawdzony tylko matematycznie, do potwierdzenia w terenie.
- Przeglądarka Uczestnika wstrzymuje stronę po wygaszeniu ekranu.
- Zależność od jednego hostingu współdzielonego, bez monitoringu.

## 9. Tryb edycji POI i zapis bez trasy

### 9.1 Model danych POI

```json
[
  {
    "type": "default",
    "name": "Punkt 1",
    "pos": "52.227726011123586, 20.99311199679942",
    "order": 1,
    "km": ""
  }
]
```

- `pos` albo `lat`/`lon` opisują pozycję.
- `type` jest opcjonalny i normalizowany do `default`, gdy jest pusty albo nieznany. Obsługiwane wartości to `zabka`, `lody`, `odpoczynek` i `default`.
- `order` jest opcjonalny. Zapis edytora normalizuje punkty do kolejności `1...N`.
- `km` jest opcjonalny i może być liczbą albo tekstem z przecinkiem. Puste pole oznacza „bez kilometra".
- Dla punktu bez `order` znacznik nie pokazuje cyfry. Dla punktu bez `km` dymek nie pokazuje kilometra.
Jeżeli POI nie ma nazwy i kilometra, kliknięcie nie otwiera pustego dymka.

### 9.2 Stan strony

Strona ma dwa stany: normalny widok i tryb edycji. Tryb edycji nie zmienia danych na dysku ani w
`live/latest.json`. W pamięci przeglądarki istnieje jedna lokalna lista POI:

1. po wejściu do trybu edycji lista jest pobrana z `poi.json`,
2. lista może być lokalnie dodawana, usuwana, przenumerowana i przesuwana,
3. zamknięcie trybu odrzuca lokalną kopię,
4. przycisk save wysyła całą listę do endpointu,
5. dopiero poprawna odpowiedź serwera zastępuje stan ekranu i kończy sesję zmienionych danych,
6. udany save pokazuje osobne powiadomienie przez 2 sekundy bez usuwania pozostałych powiadomień,
7. zamknięcie trybu usuwa `s` z URL i przeładowuje stronę, aby pobrać zapisane POI.

Nie są wykonywane częściowe zapisy ani natychmiastowe zapisy po każdym przesunięciu.

### 9.3 Autoryzacja trybu edycji

URL ma postać `https://arturserafin.com/wnb/?s=SEKRET` w przypadku docelowej lokalizacji. Sekret:

- jest sprawdzany żądaniem `POST` do `update-<SEKRET>.php` z akcją `verify`,
- nazwa endpointu pochodzi z publicznego szablonu `update-{secret}.php` w `config.js`,
- skrypt na serwerze pobiera oczekiwany sekret z własnej nazwy i porównuje go z polem `secret`,
- jest ponownie wymagany w żądaniu `save`,
- jest porównywany stałym czasem i nigdy nie trafia do `poi.json`, `config.js` ani repozytorium,
- nie daje prawa wysyłania niepoprawnej lub zbyt dużej listy POI.

Proponowana komunikacja:

```http
POST /update-<SEKRET>.php
Content-Type: application/json

{"action":"verify","secret":"..."}
```

```http
POST /update-<SEKRET>.php
Content-Type: application/json

{"action":"save","secret":"...","pois":[...]}
```

Odpowiedzi: `200` verify/save, `401` niepoprawny sekret, `422` niepoprawny model POI,
`413` zbyt duży JSON, `500` błąd zapisu. Save musi używać tego samego lock/parzystej podmiany co
pozostałe pliki danych. `.prev` jest tworzone przed atomową podmianą.

### 9.4 Edycja gestów

Warstwa edytora korzysta z Pointer Events i ma osobny rejestr znaczników POI. Próg long-press:

- domyślnie 650 ms i ruch poniżej 10 px,
- na pustej mapie po przerwaniu long-press tworzy jeden punkt na dokładnym `LatLng`,
- na znaczniku otwiera pop-over edycji,
- podczas ruchu po znaczniku pracuje osobny tryb drag; mapa nie reaguje na ten sam gest.

Drag:

- punkt przesuwa się tak, aby jego wskazywany punkt znajdował się pod wskaźnikiem;
- strzałka i trasa pod znacznikiem nie są tą samą strefą kliknięcia,
- jeśli wskaźnik dotrze do krawędzi widoku, mapa przesuwa się powoli w tym kierunku,
- podczas przesuwania i po puszczeniu najbliższy kilometr trasy jest ustawiany i zaokrąglany do trzech miejsc po przecinku,
- współrzędne i kilometr są aktualizowane lokalnie, bez natychmiastowego zapisu,
- dla punktu z kilometrem rysowana jest przerywana linia od końca strzałki POI do odpowiedniego miejsca na trasie,
- w miejscu kilometra rysowana jest mała kropka, a linie i kropki są aktualizowane inkrementalnie bez przebudowy wszystkich POI.

Normalny widok zachowuje dotychczasową klikalność znacznika (dymek) i pomija klikalność strzałki.
Pole kliknięcia jest ograniczone do kółka/ikony znacznika, bez ogona. W trybie edycji ogon
POI ma dwa razy większą długość niż `POI_TAIL_PX`.
W trybie edycji ogon POI ma dwa razy większą długość niż w konfiguracji. Pole kliknięcia
znacznika jest ograniczone do kółka/ikony i nie obejmuje ogona ani strzałki. W liście edytora
dostępne są osobny przycisk zamknięcia panelu punktu, przyciski save i zamknięcia trybu w
nagłówku strony oraz osobne powiadomienie o udanym save.

### 9.5 Kolejność i ETA

UI nie pozwala wpisać kolejności. Lista dostępnych wartości to `1...N`, gdzie `N` to bieżąca liczba
punktów. Wybór pozycji `k` przesuwa edytowany punkt na `k`, przesuwa elementy pomiędzy starym i
nowym indexem i normalizuje ciąg. Oznacza to np. zmianę punktu 4 na pozycję 1 jako:
`[4,1,2,3]`.

Renderuje się wszystkie punkty, niezależnie od obecności trasy i kilometra. Przy tworzeniu nowego punktu w trybie edycji, przy dostępnej trasie, `km` jest automatycznie ustawiany na najbliższe miejsce na trasie. Jeśli punkt przesuwa się, `km` jest aktualizowany na bieżąco. Wartość pola jest zaokrąglana do trzech miejsc po przecinku, czyli do metra. ETA jest wyłączane globalnie,
gdy którykolwiek punkt ma brak, pustą wartość lub niepoprawny `km`. Gdy wszystkie punkty mają
poprawne km, dotychczasowa logika ETA działa z trasy. Bez trasy ETA nigdy nie działa, nawet gdy
wszystkie punkty mają liczby w `km`. W trybie edycji ETA jest całkowicie ukryte i nie odświeżane.

### 9.6 Wgrywanie i usuwanie

Upload może wysłać pojedynczo GPX lub POI:

- sam POI zastępuje tylko `poi.json` i nie zmienia ani nie usuwa `WnB.gpx`,
- sam GPX zastępuje `WnB.gpx` i usuwa istniejące `poi.json`,
- wgranie GPX i POI razem zastępuje obie dane,
- przy usunięciu każdy istniejący plik jest usuwany osobno i brak drugiego pliku nie jest błędem.

Stare POI są usuwane przy nowej trasie, ponieważ nowe punkty powinny odnosić się do nowej mapy.

## 10. Edytor trasy

### 10.1 Strona i uprawnienia

`server/editor-ZMIEN-MNIE.php` jest wzorcem PHP do skopiowania do katalogu głównego strony i
zmiany nazwy na `editor-<losowy-sekret>.php` (24–128 znaków `[A-Za-z0-9_-]`). Sekret jest
wyprowadzany z nazwy skryptu, sprawdzany stałoczasowo przy `verify`, `save` i `delete`, i nie
jest przechowywany w repozytorium. Sam adres sekretnej strony stanowi zaproszenie do edytora;
sekret jest także wymagany w każdym żądaniu modyfikującym pliki.

PHP renderuje tylko szkielet strony. Widok korzysta z istniejących `config.js`, plików językowych,
`route-core.js`, Leaflet i `map-icons.js`. Wspólne `map-theme.css` i ikony POI są wykorzystywane
również przez `index.html`; duża logika bieżącej mapy nie jest przenoszona ani przebudowywana.

### 10.2 Stan i operacje na GPX

- Przy poprawnym `data/WnB.gpx` edytor wczytuje pierwszy ślad. Przy HTTP 404 pokazuje pustą trasę,
  ale nadal pobiera i pokazuje POI.
- Nazwa, punkty i linia są stanem wyłącznie w przeglądarce do chwili jawnego zapisu. Nazwa i
  kilometraż sumaryczny są w nagłówku.
- Import czyta wybrany plik przez File API (pierwszy `<trk>`); pobieranie tworzy GPX z pamięci
  przez `Blob`. Żaden z tych przepływów nie przesyła pliku na serwer.
- Przy zapisie trasy z co najmniej dwoma różnymi punktami PHP tworzy `.prev` i atomowo podmienia
  wyłącznie `data/WnB.gpx`. Jeżeli zapisana lokalnie trasa została wyczyszczona, jawny zapis po
  potwierdzeniu usuwa `WnB.gpx`, zachowując `.prev`. POI pozostają nienaruszone; nie powstaje
  wpis w historii.
- Bieżące punkty POI są widoczne i mogą pokazywać informacyjny dymek, ale nie są przeciągane,
  dodawane ani usuwane przez edytor trasy.

### 10.3 Gesty i narzędzia

Kliknięcie mapy poza trasą dopisuje punkt; pierwszy punkt jest oznaczony jako Start, a następne
nie mają osobnego oznaczenia mety. Krótki klik punktu trasy usuwa go z wyjątkiem Startu. Długi
klik punktu otwiera menu usuwania wybranego punktu lub punktów przed/za nim. Przeciągnięcie
punktu zmienia jego współrzędne. Krótki klik odcinka pokazuje kilometraż, a przytrzymanie odcinka
przez 600 ms pokazuje podgląd nowego punktu; puszczenie wskaźnika zatwierdza wstawienie go na
najbliższym miejscu trasy. Uchwyty punktów są pokazywane i wybierane, gdy są od siebie oddalone
co najmniej 14 pikseli ekranu; przy gęstych odcinkach należy przybliżyć mapę, aby wybrać punkt,
zamiast mierzyć kilometraż linii. Przeciąganie pustego obszaru mapy zachowuje możliwość
przesuwania widoku.

Narzędzia obejmują lokalny import GPX, lokalny eksport GPX, zapis/wyczyszczenie trasy, zoom i
dopasowanie trasy. Przed opuszczeniem strony przeglądarka ostrzega, jeśli lokalny stan różni się
od zapisanego. Publiczna mapa nie pokazuje dodatkowo `WnB` ani lokalizacji Użytkownika.

### 10.4 Wdrożenie

Wgraj do katalogu strony pliki `editor.css`, `editor.js`, `map-theme.css`, `map-icons.js` i
zaktualizowany `index.html`; skopiuj wzorzec PHP do tego katalogu i zmień nazwę na sekretne
`editor-<sekret>.php`. Nie wgrywaj pliku pod literalną nazwą `editor-ZMIEN-MNIE.php`. Testy i
checklista akceptacyjna znajdują się w `docs/TESTING.md`. Przed pierwszym zapisem sprawdź na
środowisku testowym, że serwer tworzy/zastępuje `data/WnB.gpx.prev` oraz że `data/poi.json`
pozostaje bez zmian.
