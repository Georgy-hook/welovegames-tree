# Обмен данными

Клиент и сервер работают на одном домене. Сессия передаётся только в HttpOnly cookie. Стартовый запрос `POST /api/session` возвращает `{ me, world, players, chat, twitchEnabled, catalog }`. При регистрации гостя ник сохраняется через команду profile. Запрос `GET /api/tree/:id` возвращает публичный профиль с размещёнными игрушками. `POST /api/logout` отзывает сессию. `GET /healthz` возвращает статус процесса.

## Socket.IO

Откройте соединение после получения cookie. Событие `players` содержит все публичные карточки. Обновляйте их по id из пакетов `updates`. Событие `world` заменяет общую ёлку целиком. Событие `state` обновляет приватное поле me, при подключении восстанавливает chat и передаёт serverTime для таймера. Событие `chat` добавляет одно сообщение. Событие `notice` уведомляет получателя о действии другого игрока.

Отправляйте `act` с объектом действия и функцией подтверждения. Успешный ответ содержит ok=true и при необходимости поля me и result. При отказе сервер возвращает ok=false и код в error. Повторный requestId одного игрока в течение 60 секунд возвращает сохранённый результат. Для команд с предметом id обозначает экземпляр в рюкзаке, key обозначает тип в каталоге.

| type | Поля и результат |
| --- | --- |
| profile | name, необязательный avatar в формате data URL либо пустая строка |
| chat | text до 200 символов |
| feed | Подкормить обе ёлки |
| hourly | В result новая игрушка |
| buy | key из каталога либо food, syringe, box. Для украшений и коробки в result игрушка |
| sell, remove, share | id игрушки |
| place | id, x, y в долях всей ёлки. Сервер запоминает placedHeight |
| vote, steal | target с id другого игрока. При краже в result полученная игрушка |
| give | target и id игрушки |
| offer | target и целая цена price от 0 до 9999 |
| accept, decline | id предложения. Отправитель может отменить его через decline |

Публичная карточка хранит id, name, avatar, twitch, twitchName, height в сантиметрах, votes, contribution, color, secondary, species, seed и online. Только у владельца есть coins, food, syringes, полный список items, giftAt, stealAt, giftsLeft, giftsReset, voted, offers и registered. Все времена в миллисекундах Unix.

У предмета есть id, key, shared, x и y. У снятого украшения x и y равны null. Для анимированных записей каталога animated=true, у staticImage есть неподвижная версия. У предложения есть id, from, to, price, color, species и expires.

[Правила и коды ошибок](SERVER.md) · [События мини-игр](GAMES.md)
