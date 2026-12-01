# TESTING: wyniki testów i plan testów

Stan na 2026-11-20. Środowisko testowe: folder `wnb` na OVH Personal. Skróty: **K6** = test obciążeniowy (`tools/`), **SYM** = symulator przejazdu (`ride.js`), **TEL** = ręczny test Artura na iPhonie, **PHP** = test skryptu serwerowego w wierszu poleceń, **MAT** = test logiki na przykładach (kod uruchomiony poza przeglądarką).

## 1. Zrobione testy i wyniki

### 1.1 Traccar Client w terenie (iPhone)

| Test | Wynik |
|---|---|
| Bez progu dystansu (2 h 36 min, High) | punkty co 300 s (32 punkty) niezależnie od ruchu: bezużyteczne; wniosek: ustawić Distance. Bateria 75% → 45% (łącznie z innym użyciem telefonu) |
| Distance 25 m, 15 min jazdy | 129 punktów, odstępy zwykle 6–8 s (zakres 5–16 s), ok. 25–32 m między punktami, dokładność 6–14 m, opóźnienie dostarczenia 0–1 s |
| Distance 25 m, 2 h 14 min (jazda, światła, lunch) | 614 punktów, 89% odstępów ≤ 10 s, 17 przerw 30–100 s na światłach (najdłuższa w ruchu ok. 103 s), opóźnienie ≤ 5 s, praca w tle bez przerw, bateria 60% → 45% (ok. 7 pp/h; iOS podaje poziom co 5 pp) |
| Postój (lunch ok. 30 min, krótszy ok. 5 min) | sygnał co ok. 301–304 s (heartbeat domyślny), bez prędkości; pozycja stała w granicach 3–9 m |

### 1.2 Hosting (K6, OVH Personal)

| Test | Wynik |
|---|---|
| Żądanie zakresowe (Range) | 206 Partial Content, `Content-Range` poprawny |
| Nagłówki `latest.json` | `application/json`, `no-cache, must-revalidate`, `nosniff` |
| `smoke.js` (10 użytkowników, 30 s) | 0 błędów, średnio 83 ms |
| `load.js` (150–200 odczytów co 7–9 s + zapis co 5 s, 6 min) | 6970 żądań, 0 błędów HTTP; odczyt p95 53 ms, zapis p95 77 ms, max 176 ms; 1 niepoprawny odczyt na 6898 |
| `burst.js` (200 wejść w 20 s + 200 jednocześnie; strona, `config.js`, GPX) | 1203 żądania, 0 błędów, p95 187 ms, max 364 ms; 200 jednoczesnych wejść obsłużone w ok. 1,4 s |

Niepoprawny odczyt (jeden na ok. 6900): hipoteza to wyścig odczytu z podmianą pliku na dysku sieciowym; strona ignoruje pojedynczy błąd (komunikat dopiero po 2 z rzędu).

### 1.3 Skrypty serwerowe (PHP w wierszu poleceń)

- **`ingest`:** GET odrzucany (405); żądanie bez pozycji ignorowane; poprawny punkt zapisany (9 węzłów = 16,7 km/h); starszy punkt, punkt z przyszłości (+1 h) i szerokość 999 ignorowane; po 30 punktach co 5 s ogon ma 25 punktów i rozpiętość 120 s; domyślnie żaden log nie powstaje.
- **`upload`**, 24 scenariusze: GET; sam GPX; GPX + POI; nowy GPX usuwa POI (z `.prev`); sam POI z BOM (BOM usuwany); POI z kilometrem poza trasą (tylko ostrzeżenie); odrzucenia: tekst zamiast XML, brak `trk`, DOCTYPE, jeden punkt, 5001 punktów, złe współrzędne, plik 2,1 MB, zły typ/pozycja/JSON/nie lista w POI, dobry GPX ze złym POI; brak plików; zbyt duże żądanie; nieznana akcja; usunięcie i usunięcie przy braku plików; tytuł z kodem HTML (poprawnie escapowany). Po wszystkich odrzuconych wgraniach pliki były **identyczne jak przed nimi**; brak pozostawionych plików tymczasowych.
- Na serwerze: **TEL** potwierdza wgrywanie, usuwanie i stan bez trasy.

### 1.4 Logika strony

| Obszar | Test | Wynik |
|---|---|---|
| Postęp WnB na trasie | MAT: symulacja całej trasy 31 km, szum GPS ok. 5 m, ogon 2 min (1484 próbki) | średni błąd 4 m, maks. 57 m, brak pomyłek na 3 skrzyżowaniach; start i meta (39 m od siebie) rozróżnione także z jednego punktu |
| ETA i stany punktów | MAT + SYM | stany: ETA, „WnB jest tutaj", „WnB stoi", wstrzymanie po minięciu punktu, utrata sygnału, zaokrąglanie; potwierdzone też **TEL** |
| Kilometr po dotknięciu trasy | MAT na prawdziwej geometrii | zygzak ze zrzutu daje jedną wartość przy zoom 12–18; 3 skrzyżowania dają dwie wartości od zoom 16 (skrzyżowanie 1 i 3 już od 12) |
| Znaczniki POI | MAT | kółko ustawia się poza trasą (trasa pionowa, pozioma, ukośna, brak trasy) |
| Poświata | MAT | kierunek i krawędź dla WnB z prawej, z góry, w rogach, w środku ekranu |
| Strzałki | MAT | rozmieszczenie i kierunek na odcinkach prostych i z zakrętem |
| Kierunek Uczestnika, kompas | MAT | wygładzanie kąta (w tym przejście przez północ), wzory kompasu dla telefonu płasko i pionowo |
| Stan „bez trasy" | MAT | 404 daje ciszę, 500 daje komunikat błędu |
| Interfejs | **TEL** (Artur) | menu i języki, strzałki, start/meta, ikony POI, kilometr, poświata, kierunek ruchu i kompas, brak trasy, wgrywanie: potwierdzone jako działające |

## 2. Lista testów akceptacyjnych (E1)

Wykonaj najpierw w `wnb`, a po przeniesieniu na adres docelowy powtórz skróconą wersję (punkty oznaczone ★).

**Urządzenia:** iPhone (Safari) ✔ podstawowo, Android (Chrome) ☐, komputer ☐.

Szybkie sprawdzenie progów czasowych bez czekania: w `config.js` ustaw tymczasowo `STOP_AFTER_SECONDS: 20`, `LOST_AFTER_SECONDS: 40`, `END_AFTER_SECONDS: 60`, a po teście przywróć 90, 480, 900.

| # | Scenariusz | iPhone | Android | Komputer |
|---|---|---|---|---|
| 1 ★ | Otwarcie strony: tytuł z długością, trasa, strzałki, start/meta, punkty POI; widać w czasie poniżej 5 s | ☐ | ☐ | ☐ |
| 2 ★ | Zgoda na lokalizację: niebieska kropka, wiązka kierunku; odmowa: komunikat, mapa i trasa działają | ☐ | ☐ | ☐ |
| 3 ★ | SYM: WnB jedzie, ogon, dymek z prędkością, przesuwanie bez odświeżania strony | ☐ | ☐ | ☐ |
| 4 | SYM z postojem: „Postój", „Prawdopodobny postój"; po 8 min szary znacznik i przycisk, wiek w dymku bez statusu; po 15 min znacznik znika (progi skrócone) | ☐ | ☐ | ☐ |
| 5 | Brak danych od WnB: komunikat „Brak danych od WnB" przy świeżym pliku bez pozycji | ☐ | ☐ | ☐ |
| 6 | Tryb samolotowy 20 s: komunikat o braku połączenia po drugim błędzie, powrót sieci znosi komunikat | ☐ | ☐ | ☐ |
| 7 | POI i ETA (SYM z postojem na punkcie): ETA, „WnB jest tutaj", ETA do kolejnego po odjeździe, ETA do mety | ☐ | ☐ | ☐ |
| 8 | Dotknięcie trasy daje kilometr, dotknięcie punktu daje nazwę i kilometr | ☐ | ☐ | ☐ |
| 9 | Poświata w stronę WnB poza ekranem i jej zanik | ☐ | ☐ | ☐ |
| 10 ★ | Podmiana trasy przez `upload` i odświeżenie strony: nowy tytuł i POI | ☐ | ☐ | ☐ |
| 11 | Usunięcie trasy: sama pozycja WnB, bez błędów, bez przycisku „Cała trasa" | ☐ | ☐ | ☐ |
| 12 | Języki PL/EN: przełączanie w menu, zapamiętanie po odświeżeniu, język telefonu przy pierwszej wizycie | ☐ | ☐ | ☐ |
| 13 | Menu: tekst o prywatności czytelny w obu językach | ☐ | ☐ | ☐ |
| 14 | Kompas po zatrzymaniu: iPhone prosi o zgodę po dotknięciu „Moja pozycja"; Android działa bez pytania | ✔ | ☐ | — |
| 15 | Po wygaszeniu ekranu i powrocie do strony odświeża się sama | ☐ | ☐ | — |
| 16 ★ | Atrybucja OpenStreetMap widoczna i klikalna | ☐ | ☐ | ☐ |
| 17 | Wolne łącze (np. ograniczenie sieci w narzędziach przeglądarki): strona ładuje się i działa | — | — | ☐ |

## 3. Plan testu terenowego (E2)

Cel: sprawdzić to, czego nie da się zasymulować.

**Przed:** w `ingest` ustaw `LOG_REQUESTS = true` (zapis surowych pozycji); wgraj trasę i punkty z prawdziwymi kilometrami; naładuj telefon do 100% i zanotuj poziom.

**W trakcie i po przejeździe zapisz:**
- poziom baterii na początku, co godzinę i na końcu (łączne udostępnianie ok. 3 h),
- czy znacznik ani razu nie zniknął (zasięg, tło, filmowanie, rozmowy),
- przy każdym punkcie POI: **prognozowane ETA w chwili odjazdu z poprzedniego punktu i faktyczny czas dotarcia**,
- zachowanie stanów (90 s, 480 s) na światłach i postojach,
- czy kierunek z GPS i kompas na iPhonie działają i czy zgadzają się z rzeczywistością,
- uwagi Uczestników (czytelność na słońcu, zrozumiałość komunikatów).

**Po:** pobierz `log/requests.log` i wyślij do analizy (odstępy, luki, dokładność, heartbeaty, ocena progów); wyłącz `LOG_REQUESTS` i usuń log; wnioski wpisz do `DECISIONS.md`.

## 4. Jak powtórzyć testy (z folderu `tools/`)

```
k6 run smoke.js
k6 run -e INGEST_URL="https://…/ingest-<SEKRET>.php" load.js
k6 run burst.js
k6 run -e INGEST_URL="https://…/ingest-<SEKRET>.php" -e START_KM=9 -e SPEED_KMH=18 -e GPX_VARIATION=15 -e STOPS="11.064:90" ride.js
```

`load.js` i `ride.js` zapisują sztuczne pozycje do `live/latest.json` (nie uruchamiaj ich podczas prawdziwego przejazdu); po `load.js` usuń `log/requests.log`, jeśli logowanie było włączone. Adresy w skryptach wskazują środowisko testowe: po przeniesieniu na adres docelowy zmień stałą `BASE`/`URL` na początku pliku.

## 5. Testy wspólnego rdzenia GPX

Z katalogu głównego repozytorium uruchom:

```
python -m http.server 8000 --bind 127.0.0.1
```

Otwórz `http://127.0.0.1:8000/tools/route-core-tests.html`. Strona wyświetla wynik testów
odczytu, walidacji, kilometrażu, serializacji GPX i nazwy pliku. Test nie wysyła danych na serwer.

## 6. Niezweryfikowane

Android i komputer, zachowanie w tle na iPhonie przez pełne 3 godziny, kierunek z GPS i kompas w prawdziwym ruchu, dokładność ETA, progi czasowe na prawdziwych światłach, wygląd na jasnym słońcu, tryb niskiego zużycia energii w iOS oraz limity wgrywania plików na hostingu przy dużych plikach.

## 7. Testy akceptacyjne trybu edycji POI

| # | Scenariusz | iPhone | Android | Komputer |
|---|---|---|---|---|
| H1 | Niepoprawny sekret nie otwiera trybu edycji i nie pozwala save | ☐ | ☐ | ☐ |
| H2 | Poprawny sekret otwiera tryb; normalne menu i fabs są ukryte, widoczne są close i save | ☐ | ☐ | ☐ |
| H3 | Long-press pustej mapy dodaje dokładnie jeden POI `default` z pustym km i ostatnim `order` | ☐ | ☐ | ☐ |
| H4 | Long-press znacznika otwiera edycję; strzałka i ogon POI nie są klikalne | ☐ | ☐ | ☐ |
| H5 | Press+move przesuwa tylko POI; po puszczeniu współrzędne są lokalnie nowe, mapa nie została przesunięta | ☐ | ☐ | ☐ |
| H6 | Drag do krawędzi przesuwa mapę i pozwala kontynuować przesuwanie POI poza początkowy ekran | ☐ | ☐ | ☐ |
| H7 | Edycja typu, nazwy i km działa; typ `default` pokazuje cyfrę `order`, typ bez kolejności nie pokazuje cyfry | ☐ | ☐ | ☐ |
| H8 | Zmiana kolejności przesuwa punkt i normalizuje pozostałe do ciągu 1…N | ☐ | ☐ | ☐ |
| H9 | Close odrzuca wszystkie zmiany bez pytania i wraca do normalnego widoku | ☐ | ☐ | ☐ |
| H10 | Save zachowuje `.prev`, podmienia `poi.json` atomowo i odświeża stan bez refreshu | ☐ | ☐ | ☐ |
| H11 | Utrata sieci podczas save zostawia zmiany lokalne i pokazuje czytelny błąd | ☐ | ☐ | ☐ |
| H12 | Usunięcie POI renumeruje pozostałe punkty | ☐ | ☐ | ☐ |
| H13 | POI jest widoczny przy 404 GPX; bez trasy brak fit i ETA | ☐ | ☐ | ☐ |
| H14 | Jeden POI bez `km` wyłącza ETA dla wszystkich POI i mety; po uzupełnieniu km ETA wraca | ☐ | ☐ | ☐ |
| H15 | Upload samych POI nie usuwa GPX; upload samego GPX usuwa stare POI; delete usuwa oba pliki i nie zwraca błędu przy braku jednego pliku | ☐ | ☐ | ☐ |

## 8. Testy akceptacyjne historii tras

| # | Scenariusz | iPhone | Android | Komputer |
|---|---|---|---|---|
| R1 | Link z planszy bez zaplanowanej trasy i link w menu otwierają listę historii | ☐ | ☐ | ☐ |
| R2 | Lista jest sortowana malejąco według nazwy pliku, pokazuje tytuł i długość, a wyszukiwanie od razu filtruje wyniki | ☐ | ☐ | ☐ |
| R3 | Lista nie pokazuje bieżącej trasy, WnB, POI, lokalizacji Użytkownika ani narzędzi mapy; atrybucja mapy pozostaje widoczna | ☐ | ☐ | ☐ |
| R4 | Własny URL trasy otwiera jej GPX bezpośrednio; podgląd nie pobiera bieżącej trasy, POI ani pozycji WnB | ☐ | ☐ | ☐ |
| R5 | Podgląd pokazuje zoom, dopasowanie trasy i lokalizację Użytkownika, ale nie przycisk WnB | ☐ | ☐ | ☐ |
| R6 | Powrót z podglądu zachowuje wyszukiwanie i pozycję listy; zamknięcie historii przywraca normalny widok | ☐ | ☐ | ☐ |
| R7 | Linki i etykiety historii działają w PL i EN; nieznany URL lub błąd pobrania pokazuje komunikat | ☐ | ☐ | ☐ |

## 9. Testy akceptacyjne edytora trasy

Testuj najpierw na `wnb-test`, po wdrożeniu wzorca pod losową nazwą `editor-<sekret>.php`.
Nie zapisuj testowej trasy na stronie docelowej. Przed testami zapisz kopię GPX i POI ze
środowiska testowego, aby móc przywrócić stan po testach backendu.

| # | Scenariusz | iPhone | Android | Komputer |
|---|---|---|---|---|
| T1 | Sekretna strona edytora ładuje mapę i POI; nie ma pozycji WnB ani Użytkownika; POI nie można przesunąć ani edytować | ☐ | ☐ | ☐ |
| T2 | Przy istniejącym GPX wczytuje się trasa i nazwa; przy 404 jest pusta mapa, bez trasy, ale POI nadal są widoczne | ☐ | ☐ | ☐ |
| T3 | Zmiana nazwy, rysowanie, import i czyszczenie nie zmieniają plików serwera; odświeżenie odrzuca niezapisane zmiany po natywnym ostrzeżeniu | ☐ | ☐ | ☐ |
| T4 | Kliknięcia pustej mapy dodają kolejne punkty i odcinki; Start nie ma opcji usunięcia, pozostałe uchwyty można krótko kliknąć, długo kliknąć (menu) i przeciągać; przy gęstych punktach pomaga zoom | ☐ | ☐ | ☐ |
| T5 | Krótki klik trasy pokazuje km; przytrzymanie odcinka pokazuje podgląd punktu przed puszczeniem, a puszczenie zatwierdza wstawienie; „Usuń wszystkie przed/za” zachowuje zaznaczony punkt | ☐ | ☐ | ☐ |
| T6 | Tytuł i łączny kilometraż reagują na zmianę trasy; „Pokaż całą trasę”, zoom i menu działają w PL/EN | ☐ | ☐ | ☐ |
| T7 | Import poprawnego GPX z dysku zastępuje lokalną trasę i nazwę; błędny, zbyt duży lub jedno-punktowy GPX nie zastępuje poprzedniego stanu | ☐ | ☐ | ☐ |
| T8 | Download GPX jest ukryty dla pustej trasy; dla trasy pobrany plik ma poprawną nazwę, tytuł i punkty oraz otwiera się w edytorze/publicznym widoku | ☐ | ☐ | ☐ |
| T9 | Zapis istniejącej trasy wymaga potwierdzenia, tworzy/zastępuje `WnB.gpx.prev`, zapisuje nowy GPX i nie zmienia `poi.json` | ☐ | ☐ | ☐ |
| T10 | Wyczyść wymaga potwierdzenia i działa lokalnie; zapis pustej trasy po potwierdzeniu usuwa tylko `WnB.gpx`, zachowuje `.prev` i POI | ☐ | ☐ | ☐ |
| T11 | Sekret niepoprawny/nieobecny uniemożliwia `verify`, `save` i `delete`; utrata sieci lub błąd zapisu pozostawia zmiany lokalne i pokazuje błąd | ☐ | ☐ | ☐ |
| T12 | Po zapisaniu jedna karta publiczna widzi aktualną trasę; import/download nie tworzy wpisu historii ani żądania zapisu do serwera | ☐ | ☐ | ☐ |
| T13 | Zmiana lokalna podczas oczekiwania na odpowiedź zapisu nie zostaje oznaczona jako zapisana ani nadpisana odpowiedzią; kolejne zapisy nie startują równolegle | ☐ | ☐ | ☐ |

Przed wdrożeniem na hostingu sprawdź składnię PHP poleceniem
`php -l server/editor-ZMIEN-MNIE.php`. Po wdrożeniu przetestuj POST `verify` z poprawnym i błędnym
sekretem, `save` z poprawnym, niepoprawnym i zbyt dużym GPX oraz `delete`; kontroluj po każdej
operacji, że modyfikowany jest wyłącznie `data/WnB.gpx` (poza jego kopią `.prev`) i że blokady
oraz pliki tymczasowe nie są publicznie dostępne.
