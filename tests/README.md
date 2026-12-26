# Проверка Propan Frame

[К проекту](../README.md) · [Поиск по симптому](#как-воспроизвести-жалобу) · [Ограничения](../docs/layout.md)

Запускайте команды из корня проекта. Достаточно Node.js 20+ и Python 3.9+. Установка зависимостей через npm или pip не требуется.

## Какой режим выбрать

| Команда | Когда применять |
| --- | --- |
| `./tools/validate.sh` или `./tools/validate.sh unit` | Для обычных изменений. Проверяет синтаксис, логику, DOM и состав обоих ZIP, включая воспроизводимость сборки |
| `./tools/validate.sh browser` | Для изменений геометрии, меню, плеера, темы и фокуса. Сценарии идут последовательно во временных профилях |
| `./tools/validate.sh all` | Перед аудитом. Сначала проверяет наличие браузеров, затем выполняет оба этапа с остановкой при ошибке |

В полном прогоне Node выводит две отдельные сводки. В каждой проверьте число ошибок и пропусков. Успешный локальный запуск без параметров покрывает только первый этап.

## Браузеры

По умолчанию нужны `google-chrome` и `firefox-esr` в PATH. Режимы `browser` и `all` завершаются с ошибкой, если какой-либо из них недоступен. Для нестандартной установки задайте пути к исполняемым файлам.

```sh
PROPAN_TEST_CHROME=/opt/google/chrome/google-chrome \
PROPAN_TEST_FIREFOX=/usr/bin/firefox-esr \
./tools/validate.sh browser
```

Chrome по умолчанию работает без окна. Это исключает зависимость полноэкранного сценария от фокуса рабочего стола. Для видимого окна под X11 задайте `PROPAN_TEST_HEADLESS=0`, под Wayland добавьте `PROPAN_TEST_OZONE=wayland`. Проверка Firefox всегда выполняется без окна.

Chrome проверяет сетки, меню, просмотр, полноэкранный режим и окно расширения. Отдельный сценарий Firefox ESR проверяет сетку Shorts на канале, пороги переноса, доступность карточек с клавиатуры и попадание указателя. Обе группы используют локальные страницы. Для проверки реальной выдачи, переходов YouTube и меню после входа нужен отдельный сеанс.

Перед выпуском запустите тест Shorts на минимальной поддерживаемой версии Firefox Desktop (153.0) и на актуальной версии. Для каждого запуска укажите путь к соответствующему браузеру в `PROPAN_TEST_FIREFOX` и убедитесь, что тест прошёл без пропусков.

## Один сценарий

Запускайте только нужный файл. Для выбора по имени используйте `--test-name-pattern` перед его путём.

```sh
node --test tests/resources.test.cjs
PROPAN_TEST_HEADLESS=1 node --test --test-name-pattern='Music outer' tests/browser/page-layout.cjs
PROPAN_TEST_FIREFOX=firefox-esr node --test tests/browser/channel-shorts.cjs
```

При прямом вызове Node без явного `PROPAN_TEST_FIREFOX` тест Shorts может быть пропущен, если Firefox ESR отсутствует. При явном пути и в обоих браузерных режимах скрипта отсутствие Firefox приводит к ошибке.

## Как воспроизвести жалобу

В таблице указаны файлы из корня проекта. Ссылки ведут прямо к коду и сценариям.

| Симптом | Где смотреть | Где проверить | Ожидаемое поведение |
|---|---|---|---|
| Shorts канала в Firefox выстраиваются в одну широкую колонку | [`profiles.css`](../extension/layout/profiles.css) | Firefox [`channel-shorts.cjs`](../tests/browser/channel-shorts.cjs) | При ширине дорожки 1017 px помещаются четыре карточки по 220 px. При другой ширине число колонок меняется. |
| При Back старая страница меняет ширину | [`page-state.js`](../extension/core/page-state.js), [`lifecycle.js`](../extension/core/lifecycle.js), [`geometry.js`](../extension/core/geometry.js) | Node [`ownership.test.cjs`](../tests/ownership.test.cjs) | Уходящий вид сохраняет владельца до замены. На неизвестном маршруте геометрия возвращается сайту. |
| Прыжок плеера или белый skeleton | [`player.js`](../extension/layout/player.js), [`watch.css`](../extension/layout/watch.css) | Chrome [`initial-layout.cjs`](../tests/browser/initial-layout.cjs) | Настоящие превью, видеокадры и theater остаются под управлением плеера. |
| Колесо или фокус застревает в fullscreen | [`fullscreen.js`](../extension/layout/fullscreen.js), [`fullscreen.css`](../extension/layout/fullscreen.css) | Chrome [`fullscreen.cjs`](../tests/browser/fullscreen.cjs) | При недоступной кнопке расширение не имитирует нажатие. |
| More метаданных открывается в стороне | [`watch-menu.js`](../extension/layout/watch-menu.js) | Chrome [`watch-menu.cjs`](../tests/browser/watch-menu.cjs) | Привязку, направление и коллизии выбирает YouTube. Save проверяется отдельно. |
| More очереди исчезает рядом с X | [`panels.css`](../extension/layout/panels.css) | Chrome [`watch-refinements.cjs`](../tests/browser/watch-refinements.cjs) | При отсутствии верхней кнопки остаётся доступной нижняя. |
| Музыка, Игротека или обычный Browse получили чужой профиль | [`page-state.js`](../extension/core/page-state.js), [`channel.css`](../extension/layout/channel.css), [`browse.css`](../extension/layout/browse.css), [`grid.css`](../extension/layout/grid.css) | Chrome [`page-layout.cjs`](../tests/browser/page-layout.cjs) | Нераспознанная структура остаётся с нативными размерами соответствующего компонента. |
| Account, Create или Notifications перекрывает управление | [`overlays.css`](../extension/layout/overlays.css) | Chrome [`page-layout.cjs`](../tests/browser/page-layout.cjs) | В тесном окне браузер и сайт выбирают размещение. См. [общие меню](../docs/layout.md#общие-меню). |
| В окне расширения отсутствует текст или обрезана версия | [`popup.js`](../extension/popup/popup.js), [`popup.css`](../extension/popup/popup.css), [`messages.json`](../extension/_locales/ru/messages.json) | Node [`popup.test.cjs`](../tests/popup.test.cjs), Chrome [`popup.cjs`](../tests/browser/popup.cjs) | Без данных манифеста строка версии скрыта. Escape закрывает окно силами браузера. |
| В ZIP пропал ресурс или расходятся сборки | [`package.py`](../tools/package.py), [`manifest.json`](../extension/manifest.json), [`firefox.json`](../browsers/firefox.json) | Node [`resources.test.cjs`](../tests/resources.test.cjs) | Существующий архив сохраняется. Для новой сборки укажите свободный путь. |

## Как поддерживать стенды

- Тесты логики и DOM называйте `tests/*.test.cjs`. В браузерную группу автоматически входят `tests/browser/*.cjs`. Общий код и тестовые страницы храните в `tests/helpers/`.
- Для Chrome используйте [изолированный профиль и канал CDP](helpers/cdp.cjs). Перед внедрением тестовой страницы Watch проверяйте [результат навигации](helpers/fixture-navigation.cjs), URL основного фрейма, `documentURI` и уникальный маркер сервера. Ошибочная страница, редирект и устаревший документ покрыты отдельными тестами.
- [Начальная компоновка](browser/initial-layout.cjs) проверяет пиксели при передаче управления плееру с непрозрачной заставкой и видимость белых видеокадров.
- Если поведение зависит от движка, воспроизведите её в том же браузере. Сохраните проверку исходного сбоя и штатного поведения в соседнем случае.
