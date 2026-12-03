# ALCHEMIX

Мобильная 2D исследовательская игра (Single-player, Offline-first) на **Godot 4.3+ (GDScript 2.0)**, основанная на последовательном преобразовании свойств веществ по детерминированно сгенерированным скрытым правилам Seed-мира.

Полный текст технического задания сохранён в [`docs/SPECIFICATION.md`](docs/SPECIFICATION.md).

---

## Архитектура проекта

```text
Alchemix/
├── docs/
│   └── SPECIFICATION.md             # Техническое задание и спецификация прототипа (v0.1.0)
├── data/
│   ├── world_config.json            # Конфигурация параметров мира (10 базовых, 16 реагентов, 30 свойств, лимит 8)
│   ├── properties.json              # Каталог из 30 свойств (6 категорий, 4 уровня редкости, RU/EN)
│   ├── ingredients.json             # Каталог из 16 веществ и спецреагентов (10 базовых + 6 катализаторов)
│   ├── reaction_categories.json     # 3 категории реакций: common, rare, hidden
│   ├── balance.json                 # Параметры генератора, CombinationSolver, открытий и адаптивной помощи
│   └── i18n/                        # Локализация интерфейса (ru.json, en.json)
├── src/
│   ├── core/                        # Чистое детерминированное ядро (RefCounted, без зависимостей от UI/SceneTree)
│   │   ├── deterministic_rng.gd     # Собственный кроссплатформенный PRNG (SFC32 + FNV-1a 32/128)
│   │   ├── state_canonicalizer.gd   # Канонизация состояний смеси
│   │   ├── mixture_state.gd         # Модель состояния смеси (метаданные отделены от идентичности)
│   │   ├── rule_engine.gd           # Детерминированный 9-шаговый движок реакций S_{n+1} = T(S_n, I_n, R)
│   │   ├── combination_solver.gd    # Поиск комбинаций (BFS, мемоизация, лимиты памяти/глубины/времени, отмена, кэш)
│   │   ├── world_validator.gd       # Проверка отсутствия конфликтов, категорий и достижимости свойств
│   │   └── seed_generator.gd        # Версионированный процедурный генератор правил по Seed
│   ├── systems/                     # Игровые системы
│   │   ├── catalog_loader.gd        # Загрузка JSON-каталогов
│   │   ├── localization_service.gd  # Разделение ID и локализованных названий (RU / EN)
│   │   ├── experiment_manager.gd    # Управление интерактивным тиглем и воспроизводимыми экспериментами
│   │   ├── discovery_manager.gd     # Открытия (Unknown / Observed / Confirmed / Mastered) и защита от ложных выводов
│   │   ├── inventory_manager.gd     # Учёт веществ, спецреагентов и синтезированных образцов
│   │   ├── research_manager.gd      # Прогресс изучения 30 свойств
│   │   ├── difficulty_manager.gd    # Адаптивные подсказки (уровни 0–4) без изменения правил мира
│   │   ├── save_manager.gd          # Атомарное сохранение (.tmp -> проверка -> замена) + резервная копия (.bak)
│   │   └── game_session.gd          # Координатор сессии (Autoload)
│   └── ui/                          # Презентационный слой (2D Mobile UI, 6 экранов)
│       ├── ui_theme.gd
│       ├── crucible_canvas.gd       # Процедурная 2D-визуализация тигля и реакций
│       ├── app_root.gd
│       └── screens/                 # MainMenu, Laboratory, DiscoveryBook, Encyclopedia, WorldInfo, Settings
├── scenes/                          # Сцены Godot 4 (.tscn) для главного окна и всех 6 экранов
├── tests/                           # Headless-тесты Godot 4 (Unit, Seed, Solver, Integration)
├── tools/
│   └── verify_godot_project.py      # Статическая проверка GDScript, сцен, контрактов JSON и чистоты ядра
├── web_preview/                     # Интерактивный браузерный предпросмотр с побитово идентичным ядром
├── project.godot                    # Конфигурация проекта Godot 4.3+ (Mobile renderer, портретный режим 720x1280)
└── export_presets.cfg               # Пресеты сборки Android APK (Offline-first) и Web (Single-threaded)
```

---

## Запуск в Godot 4.3+

1. Откройте `project.godot` в **Godot Engine 4.3+** и нажмите **Run Project (F5)**.
2. Запуск автоматических тестов без графического интерфейса (Headless CLI):
   ```bash
   godot --headless --path . -s res://tests/run_tests.gd
   ```
3. Экспорт автономного Android APK (без разрешения `INTERNET`):
   ```bash
   mkdir -p build/android
   godot --headless --path . --export-debug "Android" build/android/Alchemix.apk
   ```
4. Экспорт Web-версии:
   ```bash
   mkdir -p build/web
   godot --headless --path . --export-release "Web" build/web/index.html
   ```

---

## Верификация и интерактивный браузерный предпросмотр

Проверка синтаксиса/линтера GDScript (`gdparse`, `gdlint`), целостности сцен и прогон всех модульных/интеграционных тестов:

```bash
python3 tools/verify_godot_project.py
node tests/verify_core_and_parity.mjs
```

Запуск веб-предпросмотра (использует те же каталоги `data/*.json` и побитово идентичный алгоритм генерации Seed/реакций):

```bash
node web_preview/server.mjs
```
