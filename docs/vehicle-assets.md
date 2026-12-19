# Модели, окраска и ливреи

Skyline R34 задаёт стандарт для окраски и сменных дисков, LADA 2107 показывает путь с отдельной развёрткой кузова, AE86 использует совместимую маску для существующих наград. Гараж, магазин и заезд используют сохранённое оформление выбранной машины.

## Что подготовлено

| Модель | Исходный ассет | Готовый путь |
| --- | --- | --- |
| Skyline R34 | Один узел, одна сетка, 13 587 треугольников, колёса запечены в кузов | Четыре ступицы, UV0 и отдельная маска окраски. Подчёркнута линия плеча над арками, выровнены двери и добавлена неглубокая штамповка. [Nissan Heritage](https://www.nissan.co.jp/HERITAGE/DETAIL/280.html) |
| LADA 2107 Turbo | Раздельные материалы кузова, стёкол, оптики и колёс. У материала bodypaint не было UV | У bodypaint появились шесть ориентированных панелей UV. Сохранены исходная геометрия, стёкла, оптика, спойлер и колёсные узлы. Ливрея загружается на отдельный материал |
| AE86 | Исходная сетка хранится в архиве | Новый трёхдверный кузов из `ae86_body.py`, детали из `ae86_details.py`, замкнутые бамперы, стёкла, салон и собственная развёртка UV0. Сохранены три наградные окраски, Six Seven и диски. |
| Toyota Supra MK4 | Одна запечённая сетка с оранжевым кузовом | Передняя часть A80 пересобрана с отдельной оптикой, утопленным впуском и боковыми поворотниками. Четыре сменных колёсных узла, маска кузова и сохранённая UV0. [Toyota Media](https://media.toyota.co.uk/images/supra-exterior-1993-1996/) |
| Nissan Silvia S15 | Одна запечённая сетка с ярко-синим кузовом | Четыре ступицы, серебристые или бронзовые диски, маска кузова и ливрея Night Relay |
| Mazda RX-7 FD | Одна запечённая сетка с красным кузовом | Четыре ступицы, пять серебристых спиц или бронзовый комплект, маска кузова и ливрея Solar Sprint |
| Honda NSX | Одна запечённая сетка с белым кузовом | Подъёмная оптика NA1 с отдельными линзами и окрашиваемыми крышками. Маска кузова, Vector Six и сменные диски. [Пресс-кит Acura](https://acuranews.com/en-US/releases/release-4edb8848ab8a9f2f9a24ee004c34ca7a-1991-acura-nsx-introduction) |
| Mitsubishi Lancer Evo IX | Одна запечённая сетка с жёлтым кузовом | Четыре ступицы, золотистые или бронзовые диски, маска кузова и ливрея Stage 19 |
| Subaru Impreza WRX STI GDB | Оригинальная модель 2005 года, рестайлинг «blobeye» | Четыре отдельные ступицы, золотистые заводские и серебристые сменные диски, отдельный материал окраски |

## Кузова, оптика и повреждения

AE86 собирается из исходных сечений и отдельных деталей. После сборки выполните `python3 scripts/vehicles/bake-ae86-wraps.py`. Обе программы нанесения Six Seven используют один проектор. У R34, Silvia, RX-7, Supra A80, Evo и NSX сохранены базовые сетки и рисунки UV0. Детали добавляются их сценариями `prepare-*.py`. Панели стёкол, вставки, решётки, отражатели и выхлоп остаются отдельными от слоя краски.

У каждой машины четыре группы источников в `src/game/vehicle/optics.ts`. Координаты заданы после нормализации, нос направлен вдоль −Z. При небольшом смещении линза перемещается целиком. После разрушения в маске фары появляется объёмное гнездо с остатками стекла, а излучатель и свет на дороге выключаются. Передний и задний бамперы AE86 имеют независимые крепления. Для новой модели с такой подвеской называйте базовые детали `front_bumper` и `rear_bumper`, а дочерние элементы тем же именем с суффиксом. Не включайте в них неподвижные детали кузова.

```sh
npm run compress:models
python3 scripts/vehicles/check-vehicle-assets.py
node scripts/vehicles/verify-lights.mjs
node scripts/vehicles/verify-damage.mjs --close --looks ae86 rx7 r34 silvia evo supra nsx
node scripts/vehicles/render-options.mjs --roster ae86 rx7 r34 silvia evo supra nsx
```

В `verification-shots/damage` верхний ряд показывает целую машину, нижний ряд — два независимых удара по диагонально противоположным углам. Для проверки всех 13 машин опустите их имена. Вариант `--looks` сохраняет отдельно цвет, плёнку и сменные диски. После правок освещения проверьте крупные планы `--close` и вид с игровой камеры.

## Subaru WRX STI VA

Вторая версия VA использует новые сечения кузова, салон, оптику и колёса. Вспомогательные функции экспорта и координаты осей взяты из первой версии `prepare-subaru-va-blueprint.py`. Кузов построен по четырём заводским проекциям. Боковой вид и план задают профиль, форму арок и продольное сужение. Передний и задний виды задают форму и расположение оптики, решёток и оконных проёмов. Фотографии использованы для проверки объёма и выбора внешних деталей. Длина серийного кузова 4,595 м, ширина 1,795 м, высота 1,475 м, колёсная база 2,650 м. [Каталог Subaru](https://www.subaru.de/hubfs/Service%20und%20Zubeh%C3%B6r/Prospektarchiv/WRX/WRX_STI_MJ2015_PTA.pdf?hsLang=de#page=5) · [Чертежи и контрольные высоты](https://jikencenter.co.jp/wp-content/uploads/2018/06/JKC2015_08.pdf#page=25)

```bash
blender -b -t 3 --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-subaru-va.py
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python scripts/vehicles/check-wheel-clearance.py -- src/assets/vehicles2/subaru-va-rig.glb --roll
rtk node scripts/vehicles/render-options.mjs --roster subaru
```

## Subaru Impreza WRX STI GDB

Исходную геометрию строит `scripts/vehicles/prepare-subaru.py`. Длина заводского автомобиля 4,415 м, база 2,540 м. Характерные детали модели — контурные фары, высокий воздухозаборник капота, расширители арок и антикрыло. Модель собрана по [спецификации Subaru Canada](https://www.subaru.ca/content/7907/media/en-ca/download/2005imprezawrxsti.pdf) и фотографиям SsmIntrigue ([передняя часть](https://commons.wikimedia.org/wiki/File:2005_Subaru_Impreza_WRX_STI,_Front_Left,_06-20-2020.jpg), [задняя часть](https://commons.wikimedia.org/wiki/File:2005_Subaru_Impreza_WRX_STI,_Rear_Left,_06-20-2020.jpg), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). Фотографии служат референсом. Геометрия и материалы созданы для игры.

Профили капота, крыши и бокового остекления уточнены по [снимкам серийной WRX STI Type UK](https://www.iconicauctioneers.com/2005-subaru-impreza-wrx-sti-type-uk-ppp-rec16009-1-nec-1125). Форма фар следует изгибу передних крыльев. Стёкла, салон и оптика имеют отдельные материалы, кузов сохраняет развёртку UV0.

```bash
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-subaru.py
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python scripts/vehicles/check-wheel-clearance.py -- src/assets/vehicles2/subaru-rig.glb --roll
```

## Toyota GR Supra A90

Для GR Supra A90 исходник [Toyota Supra MK5 A90](https://sketchfab.com/3d-models/toyota-supra-mk5-a90-30528ef37af844919074498f979b9515) от pryanex (lbrtwlk) доступен под [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Копия исходного GLB](https://github.com/rup2014/Garage-Log/blob/e2fdb716fb37ccf15b307f76d45b06a076112e43/models/supra-a90.glb) соответствует версии, которую читает скрипт. База 2,47 м и габариты взяты из [спецификации Toyota](https://pressroom.toyota.com/2020-supra-product-supra/). В игре используется упрощённая сетка с отдельной развёрткой окрашиваемых деталей и сменными колёсами.

```bash
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python scripts/vehicles/prepare-supra-a90.py -- /путь/к/supra-a90.glb
rtk node scripts/vehicles/render-options.mjs --roster subaru supra-a90
```

## Контракт ассета

- Экспорт glTF 2.0 GLB. В игровом пространстве (+Y) вверх, нос смотрит в (-Z), размеры в метрах, шины касаются (Y=0). Сохранить исходник для повторной сборки и проверить масштаб после экспорта.
- Ступицы называются `hub_center_FL`, `hub_center_FR`, `hub_center_RL`, `hub_center_RR`. Кузов и ступицы имеют собственные узлы. Вращение колеса происходит вокруг X, руление передним колесом вокруг Y. Заводской комплект и сменный комплект используют один и тот же центр, вылет фиксируется относительно ступицы. У сменных дисков имена `rim_factory_<угол>` и `rim_mesh_<угол>`. Узел `wheel_carrier_<угол>` может включать суппорт и ступицу в своём центре. Игра поворачивает передний узел в сборе при рулении, а вокруг оси X вращает только ступицу, диск и шину.
- Сохранить заводские текстуры и нормали. Для нового чистого ассета развести окрашиваемый кузов, стекло, резину, оптику и декоративные детали по осмысленным материалам. Дать кузову ориентированную развёртку с отдельными левым и правым бортами, без зеркального текста. По краям островов оставить запас для фильтрации и mipmap.
- Для унаследованного атласа допускается совместимый экспорт с той же UV0 и собственной маской окраски. Маска линейная, цвет и графика в sRGB, текстуры читаются с `flipY=false`. Для машин с маской непрозрачность WebP отвечает за графику, маска ограничивает её окрашиваемой поверхностью. Для LADA текстура полностью рисует поверхность материала `bodypaint`.
- Параметры двигателя, сцепления и подвески относятся к спецификации машины и улучшениям. Смена покрытия и дисков обновляет текущую внешность без пересборки модели и сброса повреждений. Для новой детали связать совместимый слот, стабильный ID и стандартную точку крепления. Для новых моторных комплектов заранее задать отдельные модификаторы характеристик и проверить их на одном и том же автомобиле.

## Повторная сборка

Инструменты для офлайн-сборки установлены локально. Blender 4.x нужен для подготовки ассета, Python с NumPy и Pillow нужен для пакетной генерации. Игровая сборка использует готовые GLB и WebP, браузеру эти программы не нужны.

```bash
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-skyline.py
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-lada.py
python3 scripts/vehicles/bake-skyline-wraps.py
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-ae86.py
python3 scripts/vehicles/bake-ae86-wraps.py
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-supra.py
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-silvia.py
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-rx7.py
blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-nsx-evo.py
python3 scripts/vehicles/bake-supra-wraps.py
python3 scripts/vehicles/bake-silvia-wrap.py
python3 scripts/vehicles/bake-rx7-wrap.py
python3 scripts/vehicles/bake-nsx-evo-wraps.py
python3 scripts/vehicles/check-vehicle-assets.py
```

JSON для пакета Skyline имеет поля `id`, `name`, `number`, `primary`, `secondary`, `accent`, `lettering`, `layout` (`sweep` или `grid`). Пример — [skyline-liveries.json](../scripts/vehicles/skyline-liveries.json). Можно передать другой файл через `--styles` и отдельную папку через `--out`. Сначала посмотреть пакет и только затем зарегистрировать выбранные WebP в [каталоге](../src/game/vehicle-customization.ts). В шаблоне sweep на борту диагональные поля, а на крыше асимметричный рисунок. У grid ступенчатые поля, щит на капоте и номер на крыше. Для других композиций можно добавить графические панели, сохранив тот же кузов и UV.

Пример промпта для нового пакета

> Подготовь JSON из десяти оригинальных оформлений Skyline R34 по схеме в skyline-liveries.json. Дай каждому уникальный ID, номер и короткое название. Чередуй шаблоны sweep и grid, подбери контрастные палитры под ночной порт, шоссейный спринт и зимнее ралли. Сгенерируй WebP во временную папку, покажи виды слева, справа и в три четверти. В игру добавь выбранный вариант после визуальной проверки.

## Пакет нарисованных ливрей для разных машин

Собери изображения и JSON в одной папке. Каждая запись задаёт модель, стабильный ID и файлы рисунка. Для AE86, Supra, Silvia, RX‑7, Skyline, NSX и Evo подходят прозрачные PNG с левой, правой и верхней композицией. Рабочий холст 1440 × 640. На левом борту нос слева, на правом нос справа. У верхней композиции нос сверху. Когда в JSON указан один боковой рисунок, он используется на обоих бортах с читаемым текстом. Для привязки рисунка к двери или крылу рисуй левый и правый борт отдельно. Для LADA 2107 подготовь непрозрачный атлас 1536 × 1280 по её развёртке `bodypaint`.

Сделай направляющие для нужного кузова. Бирюзовая область показывает, где рисунок читается на окрашенной поверхности. Используй PNG как подложку и убери её перед экспортом рисунка.

```bash
python3 scripts/vehicles/bake-street-wraps.py --guides supra r34 --out /tmp/vehicle-wrap-guides
```

```json
[
  { "model": "supra", "id": "midnight-circuit", "left": "left.png", "right": "right.png", "top": "top.png" },
  { "model": "vaz2107turbo", "id": "dock-crew", "atlas": "lada.png" }
]
```

```bash
python3 scripts/vehicles/bake-street-wraps.py --manifest /tmp/new-wraps/batch.json --out /tmp/vehicle-wrap-review
```

Можно положить десять и более записей в один JSON. По умолчанию результат появится в папке `baked` рядом с манифестом. Скрипт один раз подготавливает проекцию для каждой модели, запекает WebP в её UV0 и ограничивает рисунок маской окраски. Для регистрации после просмотра в гараже добавь выбранные файлы в каталог и задай имя и цвет образца. `r34` — ID Skyline, `vaz2107turbo` — ID LADA с префиксом файла `lada-`.

## Мемная серия

Пакет включает Six Seven для AE86 и Supra, «Черемшу» для Silvia, «Волк · Ауф» для NSX, «Грозу» и «Нефора» для RX‑7, «Шум граффити» и «Ледяную ночь» для Skyline, а также «Северный этап» для Evo. Иллюстрации для двух персонажей лежат в `scripts/vehicles/character-art/`. Ливреи запекаются из отдельных композиций для борта и крыши в существующие UV0. Маска окраски защищает стёкла, резину и оптику. При переносе на другую модель проверять высоту доступной окрашенной полосы на дверях и границы арок.

```bash
python3 scripts/vehicles/bake-street-wraps.py
python3 scripts/vehicles/bake-street-wraps.py --design six-seven --out /tmp/vehicle-wrap-review
```

У RX‑7 подогнаны контуры передних арок и подкрылки. На каждом переднем колесе проверены 181 положение в диапазоне от −0,45 до +0,45 рад. Пересечений шины с кузовом и подкрылком нет. Заводские UV и нормали кузова сохранены.

## Приёмка

Сравнить заводской и изменённый вид на нейтральном свету, в гараже и на трассе. Проверить диски в повороте, нижнюю кромку крыльев, стёкла и оптику, читаемость номера и надписей с обоих боков. Проверить сохранение выбора, ширину 568×320 и возврат заводской комплектации. Для новых слотов перепроверить, что управление, границы кузова и повреждения работают на обычном игровом входе.

Для GLB с сеткой `chassis` и четырьмя ступицами `hub_center_*` проверь каждый комплект дисков с шиной и тормозными деталями. Blender проверяет передние ступицы от −0,45 до +0,45 рад и четыре дополнительные фазы вращения вместе с исходной. Успешный прогон сообщает `0 overlap` по всем положениям. Проверка нужна до визуального сравнения в игре.

Тот же скрипт распознаёт заводскую иерархию LADA 2107 и проверяет её четыре колёсных узла. Передние арки и задние края доработаны с сохранением авторской развёртки и атрибуции.

```bash
blender -b -t 3 --factory-startup --python-exit-code 1 \
  --python scripts/vehicles/check-wheel-clearance.py -- \
  src/assets/vehicles2/supra-rig.glb src/assets/vehicles2/r34-rig.glb \
  src/assets/vehicles2/vaz2107-rig.glb --roll
```

[Спецификация glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) · [Образцы текстур Three.js](https://threejs.org/docs/pages/Texture.html)

Карточки гаража рендерятся из готовых моделей и игровых материалов. Выполни `rtk node scripts/vehicles/render-options.mjs evo supra` после правки указанных автомобилей. Без списка команда обновляет карточки всего гаража.

Сетка BBS RS, шестиспицевые RAYS Volk Racing TE37 и пятиспицевые Work Meister S1 собраны как отдельные игровые формы. Выбор сохраняется под стабильным ID, детали подгоняются к заводским ступице, ширине и тормозам. [BBS](https://www.bbs.com/en/product-details/SUPER-RS) · [RAYS](https://www.rayswheels.co.jp/en/products/brand/detail/115) · [WORK](https://work-wheels.co.jp/en/brand/20/)

## OpenX Assets

- **Nissan 350Z (2003)**. Задний привод. [Технические данные Nissan](https://usa.nissannews.com/en-US/releases/2003-350z-press-kit) · [Модель Blue3D](https://sketchfab.com/3d-models/nissan-350z-0b6b898a28364c389b0ac82e9b476f1a).
- **Nissan Skyline GT‑R R32 (1989)**. Полный привод ATTESA E-TS. [Технические данные Nissan](https://www.nissan-global.com/EN/HERITAGE_COLLECTION/skyline_gt-r_1989.html) · [Модель Blue3D](https://sketchfab.com/3d-models/nissan-skyline-r32-gtr-e2a16f567a7e4d0ab99c0bd6460ba396).

Игровые GLB собраны из [OpenX Assets 20261015](https://github.com/vevalabs/openx-assets/releases/tag/20261015). Авторы исходников — Blue3D и участники OpenX Assets. Для файлов действуют [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) и [MPL 2.0](https://www.mozilla.org/MPL/2.0/). В Delivery Drift 86 изменены ориентация, остекление и узлы колёс, у 350Z подогнаны колёсные арки. Рецепт адаптации доступен в [скрипте сборки](../scripts/vehicles/prepare-openx-nissans.py), исходные GLB — в [архиве OpenX](https://github.com/vevalabs/openx-assets/releases/download/20261015/openx-assets-glb.zip), редактируемые .blend — в [каталоге исходников OpenX](https://github.com/vevalabs/openx-assets/tree/20261015/src/vehicles).

```bash
blender -b --factory-startup --python-exit-code 1 \
  --python scripts/vehicles/prepare-openx-nissans.py -- /путь/к/распакованной/папке/vehicles
rtk node scripts/vehicles/render-options.mjs --roster 350z r32
```

## Городской трафик

Седан, компакт, внедорожник и такси взяты из [Quaternius Cars Pack](https://quaternius.com/packs/cars.html) под [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Использованы GLB из [конвертации codepawl](https://huggingface.co/datasets/codepawl/quaternius-glb/tree/main/engine) под именами NormalCar1, NormalCar2, SUV и Taxi. Скрипт [подготовки трафика](../scripts/vehicles/prepare-quaternius-traffic.py) объединяет геометрию каждой машины в один меш с цветами вершин. В игре сохранены заводские цвета, модели выровнены по оси движения и приведены к габаритам городского трафика.


## BMW M4 Competition G82

Заднеприводная версия. [Спецификация BMW](https://newsroom.bmwgroup.com/emea/the-new-bmw-m3-competition-saloon-and-bmw-m4-competition-coupe/). Исходная модель BMW M4 Competition M Package от SRT Performance распространялась под [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Исходный GLB](https://github.com/coopercodes/bmwGLB/blob/09d92c7cecafb5a4b56122ba2fb24245c122f56e/bmw_m4_competition_m_package.glb) · [Атрибуция](https://github.com/coopercodes/bmwGLB) · [Страница источника](https://sketchfab.com/3d-models/bmw-m4-competition-m-package-5c0a2dafb1ad408d9fc9eeef9aee531b).

При первой сборке Vite скачивает оригинальный GLB в `src/assets/vehicles2/m4-g82.glb`, сверяет SHA-256 и создаёт игровую копию с Meshopt. Исходная геометрия, материалы и ливрея используются как в оригинале. Загрузчик выравнивает направление, масштабирует до 4,794 м и ставит модель на пол.

## Рыночные цены гаража

Срез российских объявлений на 4 декабря 2026 года. Для серийных моделей брали медиану подходящих объявлений Дрома и сверяли порядок цен по Авто.ру. Учитывали поколение, а при наличии подходящей выборки также кузов, двигатель и привод. По модели с несколькими предложениями диапазон описывает доступную выборку. Доступ к выдаче Авито был ограничен.

| Автомобиль | Цена в игре | Выборка и ориентиры |
| --- | ---: | --- |
| LADA 2107 Turbo | 200 000 ₽ | Игровая цена. Две подготовленные турбо-машины за 220 и 500 тыс. ₽. [Дром](https://auto.drom.ru/moscow/lada/2107/794975524.html) · [PROGONKI](https://progonki.com/market/927) |
| Toyota AE86 | 900 000 ₽ | Каталожная цена. Машина выдаётся на старте. Подготовленный AE86 за 2 млн ₽ даёт рыночный ориентир. [Дром](https://auto.drom.ru/krasnoyarsk/toyota/sprinter_trueno/212989510.html) |
| Nissan 350Z | 2 100 000 ₽ | 16 машин 3,5 л, диапазон 1,2–3,5 млн ₽, медиана 2,125 млн ₽. [Дром](https://auto.drom.ru/nissan/350z/used/) · [Авто.ру](https://auto.ru/cars/nissan/350z/used/) |
| Nissan Skyline GT‑R R34 | 2 500 000 ₽ | Игровая цена. В выборке BNR34 без ПТС за 23 млн ₽. Второе актуальное объявление — лимитированный V‑Spec II Nür за 47 млн ₽. [Авто.ру, 1999](https://auto.ru/cars/used/sale/nissan/skyline/1160160568-8d507d09/) · [Авто.ру, Nür](https://auto.ru/cars/used/sale/nissan/skyline/1128111266-ada7123c/) |
| Mitsubishi Lancer Evolution IX | 3 500 000 ₽ | 7 седанов, 2,4–11 млн ₽, медиана 3,5 млн ₽. [Дром](https://auto.drom.ru/mitsubishi/lancer_evolution/generation9/sedan/) · [Авто.ру](https://auto.ru/cars/mitsubishi/lancer_evolution/3484174/3480643/used/) |
| Nissan Silvia S15 | 3 500 000 ₽ | 11 купе 2,0 л, 2,071–5,5 млн ₽, медиана 3,5 млн ₽. [Дром](https://auto.drom.ru/nissan/silvia/generation7/used/) · [Авто.ру](https://auto.ru/cars/nissan/silvia/8300599/used/) |
| Subaru WRX STI VA | 3 900 000 ₽ | 6 машин, 3,2–4,8 млн ₽, медиана 3,925 млн ₽. [Дром](https://auto.drom.ru/subaru/wrx_sti/used/) · [Авто.ру](https://auto.ru/cars/subaru/wrx_sti/used/body-sedan/) |
| Mazda RX‑7 FD | 4 000 000 ₽ | 4 обычных FD, 2,7–8,5 млн ₽, медиана 4 млн ₽. Лимитированная Spirit R была отдельным предложением. [Дром](https://auto.drom.ru/mazda/rx-7/generation3/used/) · [Авто.ру](https://auto.ru/cars/mazda/rx_7/used/) |
| Toyota Supra A80 | 4 500 000 ₽ | 13 машин поколения A80, около 3–11 млн ₽, медиана 4,5 млн ₽. [Дром](https://auto.drom.ru/toyota/supra/generation4/used/) · [Авто.ру](https://auto.ru/cars/toyota/supra/8304263/8304264/all/) |
| Nissan Skyline GT‑R R32 | 5 500 000 ₽ | 4 BNR32, 2,85–10 млн ₽, медиана 5,5 млн ₽. Объявление о машине под восстановление исключено из расчёта. [Дром](https://auto.drom.ru/nissan/skyline_gt-r/generation8/used/) · [Авто.ру](https://auto.ru/cars/nissan/skyline/used/displacement-2600/) |
| Toyota GR Supra A90 | 7 000 000 ₽ | 14 машин 3,0 л из первой страницы выдачи, 5–11,75 млн ₽, медиана 6,975 млн ₽. [Дром](https://auto.drom.ru/toyota/supra/generation5/used/) · [Авто.ру](https://auto.ru/cars/toyota/supra/21515196/21515252/21515343/used/) |
| BMW M4 Competition G82 | 8 100 000 ₽ | 14 заднеприводных Competition мощностью 510 л.с., 5,1–11 млн ₽, медиана 8,1295 млн ₽. [Дром](https://auto.drom.ru/bmw/m4/generation2/used/?privod=2) · [Авто.ру](https://auto.ru/cars/bmw/m4/22517298/all/drive-rear_wheel/) |
| Honda NSX NA1 | 13 500 000 ₽ | Две машины 1991 года на Дроме за 12 и 15 млн ₽, медиана 13,5 млн ₽. [Дром](https://auto.drom.ru/honda/nsx/generation1/used/) · [Авто.ру](https://auto.ru/cars/honda/nsx/8294456/used/) |

## Динамика автомобилей

Числа относятся к версиям из таблицы. В гараже отображаются максимальная скорость и расчётное время 0–100 для установленного тюнинга. Заезд сохраняет аркадный масштаб: базовый разгон до 100 занимает около 40% времени дорожного ориентира. Спидометр и карточка машины используют одну шкалу. Максимальная скорость достигается на прямой на сухом асфальте.

По дорожным тестам настраиваются сила поперечного сцепления, скорость поворота, влияние массы на отклик руля на скорости и темп восстановления сцепления после отпускания ручника. Например, Silvia охотнее идёт в занос, чем Evo, тогда как Evo острее меняет направление под тягой и сильнее цепляется за асфальт. Только паспортные цифры разгона и максимальной скорости не позволяют вывести эти различия.

| Версия | Макс. скорость, км/ч | 0–100, с | Характер в игре и источники |
| --- | ---: | ---: | --- |
| Toyota Sprinter Trueno GT Apex AE86 | 200 | 8,5 | Лёгкая, охотно поворачивает, сцепление умеренное. Скорость и время по оценке каталога. [Toyota](https://www.toyota-global.com/company/history_of_toyota/75years/vehicle_lineage/car/id60009032/index.html) · [FastestLaps](https://fastestlaps.com/models/toyota-sprinter-ae86-trueno) |
| LADA 2107 Turbo | 180 | 7,5 | Игровая оценка для любительской турбосборки с короткой главной парой. Быстро реагирует на руль, легко срывается с линии. [Пример проекта](https://ngs.ru/text/auto/2026/08/31/76610293/) · [Описание доработок классики](https://www.drom.ru/info/tuning/30717.html) |
| Nissan 350Z 313 PS, 6МТ | 250 | 5,7 | Устойчивое заднеприводное купе с более тяжёлой реакцией на руль. [Пресс-материалы Nissan](https://www.vol.at/2007/08/350Z_06_07_lang.pdf#page=3) · [PistonHeads](https://www.pistonheads.com/news/ph-buying-guides/nissan-350z-2003-2009--ph-pocket-buying-guide/33900) |
| Nissan Skyline GT‑R R34 BNR34, JDM | 180 | 4,9 | Японский ограничитель. Быстрый старт, устойчив при разгоне на выходе из дуги. [FastestLaps](https://fastestlaps.com/models/nissan-skyline-gt-r) · [evo](https://www.evo.co.uk/nissan/skyline/gt-r-r34) |
| Mitsubishi Lancer Evolution IX, европейский 2.0 Turbo | 250 | 5,4 | Быстрый вход в поворот и высокий запас сцепления. [Сравнительный тест Evo IX](https://mbc.cyfrowemazowsze.pl/Content/7661/PDF/7661.pdf#page=17) · [MOTOR](https://www.whichcar.com.au/reviews/car-comparisons/2005-mitsubishi-lancer-evolution-ix-vs-subaru-impreza-wrx-sti-comparison-review) |
| Nissan Silvia S15 Spec‑R, 6МТ | 180 | 5,6 | Японский ограничитель, время по оценке каталога. Лёгкое купе с дифференциалом повышенного трения, управляемое в скольжении. [Брошюра Nissan](https://www.nengun.com/oem/nissan/silvia/silvia-december-2000-brochure) · [Automobile Catalog](https://www.automobile-catalog.com/performance/1999/2180750/nissan_silvia_spec-r_6-speed.html) |
| Subaru WRX STI VA, 2.5 Turbo | 255 | 5,2 | Высокое сцепление полного привода и плавнее реакция на входе, чем у Evo. [evo](https://www.evo.co.uk/subaru/impreza/7360/subaru-wrx-sti-2014-2019-review-specs-and-prices) |
| Mazda RX‑7 FD Twin Turbo | 250 | 5,1 | Небольшая масса, высокая отзывчивость и уверенное сцепление. Использовано заявленное время. [CompleteCar](https://www.completecar.ie/car-reviews/article/Mazda/RX-7/RX-7_%281994_-_FD%29/1742/10488/2020-Mazda-RX-7_%281994_-_FD%29-review.html) · [RAC](https://www.rac.co.uk/drive/car-reviews/mazda/rx7/rx7-1992-1995/) |
| Toyota Supra A80 Twin Turbo, 6МТ | 250 | 5,1 | Стабильна на скорости и требует больше времени на перекладку, чем RX‑7. [Пресс-релиз Toyota UK](https://media.toyota.co.uk/wp-content/uploads/sites/5/pdf/Supra-Gen4-UK-launch-pack-1993.pdf#page=2) · [Car and Driver](https://www.caranddriver.com/reviews/a15142755/toyota-supra-turbo-instrumented-test/) |
| Nissan Skyline GT‑R R32 BNR32, JDM | 180 | 5,6 | Японский ограничитель. Полный привод с заднеприводным характером на установившейся дуге. [Брошюра Nissan](https://www.nengun.com/oem/nissan/skyline-gt-r-bnr32/skyline-gt-r-august-1989-brochure) · [evo](https://www.evo.co.uk/nissan/skyline/gt-r-r32) |
| Toyota GR Supra A90 3.0, 8АТ | 250 | 4,3 | Быстро реагирует на газ, манёвреннее A80. [Toyota](https://www.toyota.co.uk/content/dam/toyota/nmsc/united-kingdom/brochure-downloads/gr-supra-march.pdf#page=5) · [What Car?](https://www.whatcar.com/toyota/gr-supra/coupe/review/n19387) |
| BMW M4 Competition G82, RWD | 250 | 3,9 | Максимальное сцепление среди заднеприводных машин в гараже, быстрые реакции при ощутимой массе. [BMW](https://www.press.bmwgroup.com/austria/article/attachment/T0439401DE/613955#page=4) · [PistonHeads](https://www-cdn.pistonheads.com/news/ph-driven/2021-bmw-m4-competition-g82--uk-review/44127) |
| Honda NSX NA1, 3.0 5МТ, экспортная | 270 | 6,0 | Среднемоторный баланс, хорошее сцепление и точный вход в поворот. [Honda](https://hondanews.com/en-US/releases/release-4edb8848ab8a9f2f9a24ee004c34ca7a-1991-acura-nsx-introduction) · [Automobile Catalog](https://www.automobile-catalog.com/make/honda/nsx/nsx_series_i/1991.html) · [MotorTrend](https://www.motortrend.com/features/1991-acura-nsx) |
