# ![Propan Frame](branding/banner.png)

<p align="center">На YouTube в ряд помещается больше роликов, а рядом с плеером остаётся больше места для названий.</p>

<p align="center">
  <a href="https://addons.mozilla.org/firefox/addon/propan-frame-for-youtube/"><strong>Установить в Firefox</strong></a> &nbsp; · &nbsp; <a href="https://github.com/PropanVibe/propan-frame/releases/tag/v1.0">О версии 1.0</a> &nbsp; · &nbsp; <a href="README.md">English</a>
</p>

## Больше места для названий

С компактными превью в рекомендациях помещается больше текста. Вот один и тот же ролик при одинаковой ширине окна.

![Рекомендации до и после включения Propan Frame. Первая карточка показана крупным планом.](branding/firefox/03-titles.png)

Слева название обрывается на «Animated…». Справа «GASLIGHT | Animated Short Film 2021» помещается на двух строках.

## Лента и просмотр

- **Главная.** Сетка подстраивается под ширину окна и боковое меню.
- **Полный экран.** Прокрути колесо вниз над видео, чтобы открыть ряд рекомендаций. Прокрути вверх, чтобы закрыть его.
- **Поиск.** Превью рекламы остаются на странице и совпадают по ширине с превью соседних роликов.
- **Каналы.** На вкладках «Видео» и Shorts между карточками остаются одинаковые интервалы.

<details>
<summary>Ещё четыре скриншота</summary>

![Два ряда видео на главной странице YouTube до и после включения Propan Frame.](branding/firefox/01-grid.png)

При этой ширине в ряд помещаются четыре ролика вместо трёх.

![Слева воспроизводится ролик, справа видны Shorts и рекомендованные видео.](branding/firefox/02-watch.png)

Shorts и компактные рекомендации расположены рядом с плеером.

![Рекламная карточка между двумя уроками по Blender в поисковой выдаче.](branding/firefox/04-search.png)

Рекламная карточка выровнена по двум соседним роликам.

![Горизонтальные видео и вертикальные Shorts на одном канале.](branding/firefox/05-channel.png)

При переключении вкладок интервалы между карточками сохраняются.

[Полная галерея с английскими подписями](branding/gallery.md)

</details>

## Установка

**Firefox для компьютера, версия 153 или новее.** Открой [Propan Frame на Firefox Add-ons](https://addons.mozilla.org/firefox/addon/propan-frame-for-youtube/) и нажми «Добавить в Firefox». Настраивать ничего не нужно.

<details>
<summary>Chrome · ручная установка из исходников</summary>

1. [Скачай исходники версии 1.0 в ZIP](https://github.com/PropanVibe/propan-frame/archive/refs/tags/v1.0.zip) и распакуй архив в постоянную папку.
2. Открой `chrome://extensions` и включи **Режим разработчика**.
3. Нажми **Загрузить распакованное расширение** и выбери папку `extension/` внутри распакованного проекта.

Сохрани эту папку на диске. Обновлять расширение нужно вручную.

</details>

<details>
<summary>Сборка и локальная проверка</summary>

Выполни команды в корне проекта с Python 3.9 или новее. Для каждой сборки выбирай новые пути к ZIP. Упаковщик не перезаписывает существующие архивы.

```sh
python3 tools/package.py firefox dist/propan-frame-firefox.zip
python3 tools/package.py chrome dist/propan-frame-chrome.zip
```

**Firefox.** Распакуй ZIP для Firefox. На странице `about:debugging#/runtime/this-firefox` нажми «Загрузить временное дополнение» и выбери распакованный `manifest.json`. Для постоянной установки нужна подпись Mozilla.

</details>

## Данные

Расширение меняет компоновку страниц `www.youtube.com` в браузере. В нём нет аналитики, история просмотров не отправляется разработчику.

## Разработка

Для проверки нужны Node.js 20+ и Python 3.9+. Запусти `./tools/validate.sh`. Команда `./tools/validate.sh all` добавит браузерные тесты в Chrome и Firefox ESR.

[Руководство по тестам](tests/README.md) · [Компоновка и ограничения](docs/layout.md) · [Материалы для магазинов](branding/README.md)

---

По вопросам работы расширения и использования символики [свяжитесь с разработчиком](https://propanvibe.github.io/#contact).

Код и текст документации доступны по [лицензии MIT](LICENSE) · [Условия использования графики](BRANDING.md)

Независимый проект PropanVibe без связи с Google и YouTube. YouTube — товарный знак Google LLC. [Правила Google](https://about.google/brand-resource-center/)
