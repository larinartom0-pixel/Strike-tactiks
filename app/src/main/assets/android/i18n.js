/**
 * Multi-language (EN / UK / RU) support & mobile touch tutorial strings for Strike Tactics.
 * Persists selected language in localStorage under 'st_android_lang'.
 */
(function () {
  'use strict';

  var LANG_KEY = 'st_android_lang';
  var VALID = { en: true, uk: true, ru: true };

  function loadLang() {
    try {
      var v = (localStorage.getItem(LANG_KEY) || 'en').toLowerCase();
      if (VALID[v]) return v;
    } catch (e) {}
    return 'en';
  }

  var currentLang = loadLang();

  var DICT = {
    uk: {
      // Main lobby & buttons
      'New Game': 'Нова гра',
      'Find Game': 'Знайти гру',
      'Map Editor': 'Редактор карт',
      'Map Name': 'Назва карти',
      'Room Name': 'Назва кімнати',
      'Game Type': 'Тип гри',
      'Players': 'Гравці',
      'Host': 'Хост',
      'Status': 'Статус',
      'Online': 'Онлайн',
      'Welcome': 'Вітаємо',
      'Finding players(s) on': 'Пошук гравців на',
      'LINK': 'ПОСИЛАННЯ',
      // Room setup
      'Game Room': 'Ігрова кімната',
      'Start Game': 'Почати гру',
      'Return to lobby': 'До лобі',
      'Return to Lobby': 'До лобі',
      'Team': 'Команда',
      'Player': 'Гравець',
      'Observer': 'Спостерігач',
      'Observers:': 'Спостерігачі:',
      'Spectate': 'Спостерігати',
      'Join Slot': 'Увійти в слот',
      'Open': 'Вільно',
      '+AI': '+Бот',
      'easy': 'легкий',
      'medium': 'середній',
      'hard': 'важкий',
      'Standard': 'Стандарт',
      'Deathmatch': 'Бій на смерть',
      'Survival': 'Виживання',
      'Connecting': 'Підключення',
      'Connected': 'Підключено',
      'Ping': 'Пінг',
      'Players in room': 'Гравці в кімнаті',
      'Register free': 'Реєстрація',
      // In-game & Options
      'Options': 'Налаштування',
      'Surrender': 'Здатися',
      'Back': 'Назад',
      'Settings Defaults': 'Скинути налаштування',
      'Hotkey Defaults': 'Скинути клавіші',
      'Key Bindings': 'Гарячі клавіші',
      'System Hotkeys': 'Системні клавіші',
      'Military': 'Армія',
      'Economy': 'Економіка',
      'Overall': 'Загалом',
      'Military Score': 'Військовий рахунок',
      'Economy Score': 'Економічний рахунок',
      'Total Score': 'Загальний рахунок',
      'Victory!': 'Перемога!',
      'Defeat!': 'Поразка!',
      'Purchase Strike Tactics to access all game content.': 'Придбайте Strike Tactics для доступу до всього контенту.',
      'Type here to chat...': 'Введіть повідомлення...',
      'Enter message here and hit enter...': 'Введіть повідомлення і натисніть Enter...',
      // Status tags
      'open': 'відкрито',
      'full': 'заповнено',
      'running': 'у грі',
      'ended': 'завершено',
      'total': 'всього',
      'here': 'тут',
      // Tutorial prompt & UI
      'Tutorial': 'Навчання',
      'PLAY TUTORIAL?': 'ПРОЙТИ НАВЧАННЯ?',
      'NEW GAME': 'НОВА ГРА',
      'START TUTORIAL': 'ПОЧАТИ НАВЧАННЯ',
      'Skip Tutorial »': 'Пропустити навчання »',
      'UI Scale:': 'Масштаб інтерфейсу:',
      'Lobby': 'Лобі',
      'Tools': 'Інструменти',
      'Pan': 'Камера',
      'Paint': 'Пензель',
      'Place': 'Ставити',
      'Cancel': 'Скасувати',
      'Reset filters': 'Скинути фільтри',
      'Language': 'Мова',
      'No games created.': 'Немає створених ігор.',
      'Create one.': 'Створити.',
      'Search': 'Пошук',
      'Apply': 'Застосувати',
      'Official': 'Офіційні',
      'Community': 'Спільноти',
      'All': 'Усі',
      'Connection lost — game paused. Waiting to reconnect…': 'Зʼєднання втрачено — гру призупинено. Очікування відновлення…',
      'Connection restored — syncing latest battle state…': 'Зʼєднання відновлено — синхронізація бою…',
      'Temporarily hosting': 'Тимчасовий хост',
      'Watch (Spectate)': 'Дивитися',
      'Cancel Building': 'Скасувати будівлю',
      'P2P': 'P2P Мережа',
      'WebRTC Direct': 'Пряме підключення',
      'Offline': 'Немає мережі',
      'Nick': 'Нік',
      'Save': 'OK',
      'Saved': '✓'
    },
    ru: {
      // Main lobby & buttons
      'New Game': 'Новая игра',
      'Find Game': 'Найти игру',
      'Map Editor': 'Редактор карт',
      'Map Name': 'Название карты',
      'Room Name': 'Название комнаты',
      'Game Type': 'Тип игры',
      'Players': 'Игроки',
      'Host': 'Хост',
      'Status': 'Статус',
      'Online': 'Онлайн',
      'Welcome': 'Добро пожаловать',
      'Finding players(s) on': 'Поиск игроков на',
      'LINK': 'ССЫЛКА',
      // Room setup
      'Game Room': 'Игровая комната',
      'Start Game': 'Начать игру',
      'Return to lobby': 'В лобби',
      'Return to Lobby': 'В лобби',
      'Team': 'Команда',
      'Player': 'Игрок',
      'Observer': 'Наблюдатель',
      'Observers:': 'Наблюдатели:',
      'Spectate': 'Наблюдать',
      'Join Slot': 'Занять слот',
      'Open': 'Свободно',
      '+AI': '+Бот',
      'easy': 'легкий',
      'medium': 'средний',
      'hard': 'сложный',
      'Standard': 'Стандарт',
      'Deathmatch': 'Бой насмерть',
      'Survival': 'Выживание',
      'Connecting': 'Подключение',
      'Connected': 'Подключен',
      'Ping': 'Пинг',
      'Players in room': 'Игроки в комнате',
      'Register free': 'Регистрация',
      // In-game & Options
      'Options': 'Настройки',
      'Surrender': 'Сдаться',
      'Back': 'Назад',
      'Settings Defaults': 'Сбросить настройки',
      'Hotkey Defaults': 'Сбросить клавиши',
      'Key Bindings': 'Горячие клавиши',
      'System Hotkeys': 'Системные клавиши',
      'Military': 'Армия',
      'Economy': 'Экономика',
      'Overall': 'Итого',
      'Military Score': 'Военный счёт',
      'Economy Score': 'Экономический счёт',
      'Total Score': 'Общий счёт',
      'Victory!': 'Победа!',
      'Defeat!': 'Поражение!',
      'Purchase Strike Tactics to access all game content.': 'Приобретите Strike Tactics для доступа ко всему контенту.',
      'Type here to chat...': 'Введите сообщение...',
      'Enter message here and hit enter...': 'Введите сообщение и нажмите Enter...',
      // Status tags
      'open': 'открыто',
      'full': 'заполнено',
      'running': 'в игре',
      'ended': 'завершено',
      'total': 'всего',
      'here': 'здесь',
      // Tutorial prompt & UI
      'Tutorial': 'Обучение',
      'PLAY TUTORIAL?': 'ПРОЙТИ ОБУЧЕНИЕ?',
      'NEW GAME': 'НОВАЯ ИГРА',
      'START TUTORIAL': 'НАЧАТЬ ОБУЧЕНИЕ',
      'Skip Tutorial »': 'Пропустить обучение »',
      'UI Scale:': 'Масштаб интерфейса:',
      'Lobby': 'Лобби',
      'Tools': 'Инструменты',
      'Pan': 'Камера',
      'Paint': 'Кисть',
      'Place': 'Ставить',
      'Cancel': 'Отмена',
      'Reset filters': 'Сбросить фильтры',
      'Language': 'Язык',
      'No games created.': 'Нет созданных игр.',
      'Create one.': 'Создать.',
      'Search': 'Поиск',
      'Apply': 'Применить',
      'Official': 'Официальные',
      'Community': 'Сообщества',
      'All': 'Все',
      'Connection lost — game paused. Waiting to reconnect…': 'Соединение потеряно — игра приостановлена. Ожидание сети…',
      'Connection restored — syncing latest battle state…': 'Соединение восстановлено — синхронизация боя…',
      'Temporarily hosting': 'Временный хост',
      'Watch (Spectate)': 'Смотреть',
      'Cancel Building': 'Отменить постройку',
      'P2P': 'P2P Сеть',
      'WebRTC Direct': 'Прямое подключение',
      'Offline': 'Нет сети',
      'Nick': 'Ник',
      'Save': 'OK',
      'Saved': '✓'
    }
  };

  function t(key) {
    if (key == null) return '';
    var s = String(key);
    if (currentLang === 'en') return s;
    var table = DICT[currentLang];
    if (table && Object.prototype.hasOwnProperty.call(table, s)) {
      return table[s];
    }
    return s;
  }

  function getTutorialHtml() {
    if (currentLang === 'uk') {
      return '<ul id="tutorial_ul">' +
        '<li id="tutorial_build_silo" class="active">Крок 1: Торкніться дроїда-будівельника, виберіть у меню Силос, потім торкніться землі біля дерев для перегляду і двічі торкніться, щоб побудувати.<p class="tuttip" style="display:none;">ПІДКАЗКА: 1-й дотик показує місце будівлі, подвійний дотик — починає будівництво.</p></li>' +
        '<li id="tutorial_gather_carbon">Крок 2: Торкніться дроїда-будівельника, потім торкніться покладу руди (жовті прямокутники на мінікарті), щоб почати видобуток.</li>' +
        '<li id="tutorial_build_factory">Крок 3: Виберіть дроїда-будівельника і побудуйте завод мехів (дотик — приціл, подвійний дотик — будівництво).</li>' +
        '<li id="tutorial_build_unit">Крок 4: Коли завод побудується, торкніться його і замовте юніта у меню виробництва.</li>' +
        '<li id="tutorial_move_unit">Крок 5: Коли юніт буде готовий, торкніться його (або виділіть рамкою двома пальцями) і торкніться точки на карті, щоб відправити туди.<p class="tuttip" style="display:none;">Тепер торкніться точки на карті.</p></li>' +
        '<li id="tutorial_attack_enemy">Крок 6: Знайдіть ворожу базу у правому верхньому куті та знищіть її своїм юнітом!<p class="tuttip tutarrow">ПІДКАЗКА: Ведіть 1 пальцем, щоб рухати камеру, і користуйтесь повзунком масштабу зліва.</p><p class="tuttip tutclick">ПІДКАЗКА: Торкайтесь землі з вибраним юнітом, щоб досліджувати карту та знайти ворога.</p></li>' +
        '<li id="tutorial_build_worker">Крок 7: Торкніться командного центру і замовте ще одного дроїда-будівельника з меню виробництва.</li>' +
        '</ul>';
    }
    if (currentLang === 'ru') {
      return '<ul id="tutorial_ul">' +
        '<li id="tutorial_build_silo" class="active">Шаг 1: Нажмите на дроида-строителя, выберите в меню Силос, затем нажмите на землю рядом с деревьями для предпросмотра и дважды нажмите, чтобы построить.<p class="tuttip" style="display:none;">ПОДСКАЗКА: 1-е нажатие показывает место, двойное нажатие — строит здание.</p></li>' +
        '<li id="tutorial_gather_carbon">Шаг 2: Выберите дроида-строителя и нажмите на залежи руды (жёлтые прямоугольники на миникарте), чтобы начать добычу.</li>' +
        '<li id="tutorial_build_factory">Шаг 3: Выберите дроида-строителя и постройте завод мехов (нажатие — предпросмотр, двойное нажатие — постройка).</li>' +
        '<li id="tutorial_build_unit">Шаг 4: Когда завод построится, нажмите на него и закажите юнита в меню производства.</li>' +
        '<li id="tutorial_move_unit">Шаг 5: Когда юнит будет готов, нажмите на него (или выделите рамкой двумя пальцами) и нажмите на карту, чтобы отправить его туда.<p class="tuttip" style="display:none;">Теперь нажмите на точку на карте.</p></li>' +
        '<li id="tutorial_attack_enemy">Шаг 6: Найдите вражескую базу в правом верхнем углу и уничтожьте её своим юнитом!<p class="tuttip tutarrow">ПОДСКАЗКА: Ведите 1 пальцем, чтобы двигать камеру, и используйте ползунок зума слева.</p><p class="tuttip tutclick">ПОДСКАЗКА: Нажимайте на карту с выбранным юнитом, чтобы разведать местность и найти врага.</p></li>' +
        '<li id="tutorial_build_worker">Шаг 7: Нажмите на командный центр и закажите ещё одного дроида-строителя из меню производства.</li>' +
        '</ul>';
    }
    return '<ul id="tutorial_ul">' +
      '<li id="tutorial_build_silo" class="active">Step 1: Tap a worker droid, choose Silo from the menu, tap the ground near trees to preview, then double-tap to build.<p class="tuttip" style="display:none;">TIP: 1st tap places the ghost preview, double-tap confirms construction.</p></li>' +
      '<li id="tutorial_gather_carbon">Step 2: Tap a worker droid, then tap an ore plot (yellow rectangles on the minimap) to harvest ore.</li>' +
      '<li id="tutorial_build_factory">Step 3: Select a worker droid and build a mech factory (tap to preview, double-tap to build).</li>' +
      '<li id="tutorial_build_unit">Step 4: After the factory completes, tap it and build a unit from the production menu.</li>' +
      '<li id="tutorial_move_unit">Step 5: After your unit is ready, tap it (or use 2 fingers for a selection box) and tap the ground to move it.<p class="tuttip" style="display:none;">Now tap a spot on the map.</p></li>' +
      '<li id="tutorial_attack_enemy">Step 6: Find the enemy command center in the upper right and destroy it with your unit!<p class="tuttip tutarrow">TIP: Drag with 1 finger to pan the map and use the left slider to zoom.</p><p class="tuttip tutclick">TIP: Keep tapping the ground with your unit selected to scout and find the enemy.</p></li>' +
      '<li id="tutorial_build_worker">Step 7: Tap your command center and build a worker droid from the production menu.</li>' +
      '</ul>';
  }

  function getTutorialDoneHtml() {
    if (currentLang === 'uk') {
      return '<li style="display: list-item"><p class="tuttip animate-flicker">Вітаємо, ви завершили навчання!</p></li>' +
        '<li>Що далі?</li>' +
        '<li style="display: list-item">Поверніться в лобі, щоб зіграти проти ботів або інших гравців!</li></ul>';
    }
    if (currentLang === 'ru') {
      return '<li style="display: list-item"><p class="tuttip animate-flicker">Поздравляем, вы завершили обучение!</p></li>' +
        '<li>Что дальше?</li>' +
        '<li style="display: list-item">Вернитесь в лобби, чтобы сыграть против ботов или других игроков!</li></ul>';
    }
    return '<li style="display: list-item"><p class="tuttip animate-flicker">Congratulations, you have completed the tutorial!</p></li>' +
      '<li>What now?</li>' +
      '<li style="display: list-item">Return to the lobby to play against AI or other players!</li></ul>';
  }

  function getTutorialPromptCopy() {
    if (currentLang === 'uk') {
      return {
        title: 'ПРОЙТИ НАВЧАННЯ?',
        body: 'Це ваша перша гра. Бажаєте спочатку пройти навчання керуванню на телефоні, будівництву та створенню юнітів?',
        skip: 'НОВА ГРА',
        start: 'ПОЧАТИ НАВЧАННЯ'
      };
    }
    if (currentLang === 'ru') {
      return {
        title: 'ПРОЙТИ ОБУЧЕНИЕ?',
        body: 'Это ваша первая игра. Хотите сначала пройти обучение управлению на телефоне, строительству и созданию юнитов?',
        skip: 'НОВАЯ ИГРА',
        start: 'НАЧАТЬ ОБУЧЕНИЕ'
      };
    }
    return {
      title: 'PLAY TUTORIAL?',
      body: 'This is your first game. Would you like to launch the tutorial to learn touch controls, building, and unit production?',
      skip: 'NEW GAME',
      start: 'START TUTORIAL'
    };
  }

  function getSkipConfirmText() {
    if (currentLang === 'uk') return 'Ви впевнені, що хочете пропустити навчання?';
    if (currentLang === 'ru') return 'Вы уверены, что хотите пропустить обучение?';
    return 'Are you sure you want to skip the tutorial? This is not recommended if you have not played an RTS game before.';
  }

  // Exact text replacement map for DOM elements rendered before or outside w()
  function setIfText(el, enText) {
    if (!el) return;
    if (!el.getAttribute('data-st-en')) el.setAttribute('data-st-en', enText);
    var want = t(el.getAttribute('data-st-en'));
    if (el.textContent !== want) el.textContent = want;
  }

  function applyDom() {
    try {
      document.documentElement.setAttribute('lang', currentLang);
    } catch (e) {}

    // Lobby buttons
    setIfText(document.getElementById('new_game'), 'New Game');
    setIfText(document.getElementById('find_game'), 'Find Game');
    setIfText(document.getElementById('map_editor_button'), 'Map Editor');
    setIfText(document.getElementById('start_game'), 'Start Game');
    setIfText(document.getElementById('add_ai'), '+AI');
    setIfText(document.getElementById('skip_tut'), 'Skip Tutorial »');

    // Server card P2P label & live offline status
    var sNameEl = document.getElementById('server_name');
    if (sNameEl) {
      var snTxt = t('P2P');
      if (sNameEl.textContent !== snTxt) sNameEl.textContent = snTxt;
    }
    var sLocEl = document.getElementById('server_loc');
    if (sLocEl) {
      var isOff = (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        (window.STP2P && typeof window.STP2P.getSnapshot === 'function' && window.STP2P.getSnapshot().serverOnline === false);
      var slTxt = t(isOff ? 'Offline' : 'WebRTC Direct');
      if (sLocEl.textContent !== slTxt) sLocEl.textContent = slTxt;
    }

    // DataTable headers in #games_list
    var ths = document.querySelectorAll('#games_list thead th');
    var headerEn = ['Room Name', 'Game Type', 'Players', 'Host', 'Status'];
    for (var i = 0; i < ths.length && i < headerEn.length; i++) {
      setIfText(ths[i], headerEn[i]);
    }

    // Empty table message
    var emptyTd = document.querySelector('#games_list td.dataTables_empty');
    if (emptyTd) setIfText(emptyTd, 'No games created.');

    // Status pills inside #games_list
    var statusSpans = document.querySelectorAll('#games_list span.room_status');
    for (var si = 0; si < statusSpans.length; si++) {
      var stEl = statusSpans[si];
      var cls = stEl.className || '';
      if (cls.indexOf('open') !== -1) setIfText(stEl, 'open');
      else if (cls.indexOf('full') !== -1) setIfText(stEl, 'full');
      else if (cls.indexOf('running') !== -1) setIfText(stEl, 'running');
      else if (cls.indexOf('ended') !== -1) setIfText(stEl, 'ended');
    }

    // Register box text in main menu
    var regBox = document.getElementById('register_box') || document.querySelector('#lobby_online .register_box, #lobby_online > div:last-child');
    if (regBox && /Register a free account|Зареєструйте безкоштовний|Зарегистрируйте бесплатный/i.test(regBox.textContent || '')) {
      var regLinks = regBox.querySelectorAll('a');
      if (regLinks.length >= 2) {
        if (currentLang === 'uk') {
          if (regBox.getAttribute('data-st-lang') !== 'uk') {
            regBox.setAttribute('data-st-lang', 'uk');
            regLinks[0].textContent = 'Зареєструйте акаунт';
            regLinks[1].textContent = 'тут';
            regBox.childNodes.forEach(function (n) {
              if (n.nodeType === 3) {
                var tx = n.textContent;
                if (tx.indexOf('play') !== -1 || tx.indexOf('рейтинг') !== -1) n.textContent = ' для рейтингових ігор. Вже є акаунт? Вхід ';
              }
            });
          }
        } else if (currentLang === 'ru') {
          if (regBox.getAttribute('data-st-lang') !== 'ru') {
            regBox.setAttribute('data-st-lang', 'ru');
            regLinks[0].textContent = 'Зарегистрируйте аккаунт';
            regLinks[1].textContent = 'здесь';
            regBox.childNodes.forEach(function (n) {
              if (n.nodeType === 3) {
                var tx = n.textContent;
                if (tx.indexOf('play') !== -1 || tx.indexOf('рейтинг') !== -1) n.textContent = ' для рейтинговых игр. Уже есть аккаунт? Вход ';
              }
            });
          }
        } else if (regBox.getAttribute('data-st-lang') !== 'en') {
          regBox.setAttribute('data-st-lang', 'en');
          regLinks[0].textContent = 'Register a free account';
          regLinks[1].textContent = 'here';
          regBox.childNodes.forEach(function (n) {
            if (n.nodeType === 3) {
              var tx = n.textContent;
              if (tx.indexOf('рейтинг') !== -1) n.textContent = ' to play ranked games. Have an account? Login ';
            }
          });
        }
      }
    }

    // Room setup dynamic labels
    var obsLabel = document.querySelector('#st-observers-box .st-obs-label');
    if (obsLabel) setIfText(obsLabel, 'Observers:');

    var specBtn = document.getElementById('st-spectate-btn');
    if (specBtn) {
      var wantSpec = specBtn.classList.contains('active') ? t('Join Slot') : t('Spectate');
      if (specBtn.textContent !== wantSpec) specBtn.textContent = wantSpec;
    }

    var openCells = document.querySelectorAll('#current_room tr.empty_player .player_name_td');
    for (var oi = 0; oi < openCells.length; oi++) {
      var oc = openCells[oi];
      var ot = (oc.textContent || '').trim();
      if (ot === 'Open' || ot === 'Вільно' || ot === 'Свободно') {
        if (oc.textContent !== t('Open')) oc.textContent = t('Open');
      }
    }

    // Options menu labels
    var optsBtn = document.getElementById('options_button');
    if (optsBtn) setIfText(optsBtn, 'Options');
    var lobbyBtn = document.getElementById('return_to_lobby_button');
    if (lobbyBtn) {
      var lbTxt = (lobbyBtn.textContent || '').trim();
      if (lbTxt === 'Surrender' || lbTxt === 'Здатися' || lbTxt === 'Сдаться') {
        lobbyBtn.textContent = t('Surrender');
      } else if (lbTxt === 'Return to lobby' || lbTxt === 'До лобі' || lbTxt === 'В лобби') {
        lobbyBtn.textContent = t('Return to lobby');
      }
    }
    var scaleLbl = document.querySelector('#st-ui-scale-row .slider_label');
    if (scaleLbl) setIfText(scaleLbl, 'UI Scale:');

    // Editor bar labels
    setIfText(document.getElementById('st-ed-exit'), 'Lobby');
    setIfText(document.getElementById('st-ed-tools'), 'Tools');
    setIfText(document.getElementById('st-ed-cancel'), 'Cancel');

    // Sync active highlight on language switcher buttons
    var langBtns = document.querySelectorAll('.st-lang-btn');
    for (var bi = 0; bi < langBtns.length; bi++) {
      langBtns[bi].classList.toggle('active', langBtns[bi].getAttribute('data-lang') === currentLang);
    }

    // Sync live chat placeholder
    var chatInput = document.getElementById('m');
    if (chatInput) chatInput.setAttribute('placeholder', t('Type here to chat...'));

    // Sync nickname editor label & current value when not actively focused
    var nickLbl = document.querySelector('#st-nick-bar .st-nick-label');
    if (nickLbl) nickLbl.textContent = t('Nick') + ':';
    var nickInput = document.getElementById('st-nick-input');
    if (nickInput && document.activeElement !== nickInput && window.STP2P && typeof window.STP2P.getPlayerName === 'function') {
      var curNick = window.STP2P.getPlayerName();
      if (curNick && nickInput.value !== curNick) nickInput.value = curNick;
    }
  }

  function injectNicknameEditor(host, beforeEl) {
    if (!host || document.getElementById('st-nick-bar')) return;
    var bar = document.createElement('div');
    bar.id = 'st-nick-bar';
    bar.className = 'st-nick-bar';
    var initialNick = (window.STP2P && typeof window.STP2P.getPlayerName === 'function')
      ? window.STP2P.getPlayerName()
      : '';
    bar.innerHTML =
      '<span class="st-nick-label">' + t('Nick') + ':</span>' +
      '<input id="st-nick-input" class="st-nick-input" type="text" maxlength="20" autocomplete="off" spellcheck="false" />' +
      '<button id="st-nick-save" type="button" class="st-nick-save">' + t('Save') + '</button>';
    if (beforeEl) {
      host.insertBefore(bar, beforeEl);
    } else {
      host.appendChild(bar);
    }
    var input = document.getElementById('st-nick-input');
    var saveBtn = document.getElementById('st-nick-save');
    if (input) input.value = initialNick || '';

    function commitNick() {
      if (!input || !window.STP2P || typeof window.STP2P.setPlayerName !== 'function') return;
      var saved = window.STP2P.setPlayerName(input.value);
      input.value = saved;
      if (typeof window.__ST_onPlayerNameChanged === 'function') {
        window.__ST_onPlayerNameChanged(saved);
      }
      if (saveBtn) {
        saveBtn.textContent = t('Saved');
        saveBtn.classList.add('saved');
        setTimeout(function () {
          if (saveBtn) {
            saveBtn.textContent = t('Save');
            saveBtn.classList.remove('saved');
          }
        }, 1200);
      }
      if (window.__STLog) window.__STLog('INFO', 'Nickname -> ' + saved);
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        commitNick();
      });
    }
    if (input) {
      input.addEventListener('keydown', function (ev) {
        ev.stopPropagation();
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commitNick();
          input.blur();
        }
      });
      input.addEventListener('keyup', function (ev) { ev.stopPropagation(); });
      input.addEventListener('keypress', function (ev) { ev.stopPropagation(); });
    }
    ['touchstart', 'touchmove', 'touchend'].forEach(function (evName) {
      bar.addEventListener(evName, function (ev) { ev.stopPropagation(); }, { passive: true });
    });
  }

  function injectLanguageSwitcher() {
    var host = document.getElementById('lobby_online');
    if (!host || document.getElementById('st-lang-switcher')) return;
    var wrap = document.createElement('div');
    wrap.id = 'st-lang-switcher';
    wrap.className = 'st-lang-switcher';
    wrap.innerHTML =
      '<span class="st-lang-label">' + t('Language') + ':</span>' +
      '<div class="st-lang-group">' +
      '<button type="button" class="st-lang-btn" data-lang="en">EN</button>' +
      '<button type="button" class="st-lang-btn" data-lang="uk">UK</button>' +
      '<button type="button" class="st-lang-btn" data-lang="ru">RU</button>' +
      '</div>';
    // Insert right before register box if present, else append inside #lobby_online
    var reg = host.lastElementChild;
    if (reg && /Register|Зареєстру|Зарегистриру/i.test(reg.textContent || '')) {
      host.insertBefore(wrap, reg);
    } else {
      host.appendChild(wrap);
    }
    injectNicknameEditor(host, wrap);

    var btns = wrap.querySelectorAll('.st-lang-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        setLang(this.getAttribute('data-lang'));
      });
    }
    ['touchstart', 'touchmove', 'touchend'].forEach(function (evName) {
      wrap.addEventListener(evName, function (ev) { ev.stopPropagation(); }, { passive: true });
    });
    applyDom();
  }

  function setLang(lang) {
    var clean = String(lang || 'en').toLowerCase();
    if (!VALID[clean]) clean = 'en';
    currentLang = clean;
    try { localStorage.setItem(LANG_KEY, clean); } catch (e) {}
    try {
      if (typeof userLanguage !== 'undefined') userLanguage = clean;
    } catch (e) {}
    var lbl = document.querySelector('#st-lang-switcher .st-lang-label');
    if (lbl) lbl.textContent = t('Language') + ':';
    applyDom();
    if (window.__STLog) window.__STLog('INFO', 'Language -> ' + clean.toUpperCase());
  }

  window.STI18N = {
    getLang: function () { return currentLang; },
    setLang: setLang,
    t: t,
    applyDom: applyDom,
    injectLanguageSwitcher: injectLanguageSwitcher,
    getTutorialHtml: getTutorialHtml,
    getTutorialDoneHtml: getTutorialDoneHtml,
    getTutorialPromptCopy: getTutorialPromptCopy,
    getSkipConfirmText: getSkipConfirmText
  };
})();
