import { ATTACK_FACES, DEFAULT_LAYOUT, layoutFor, legalSteps, makeLandmarks } from './board.mjs';

const board = document.querySelector('#board');
const controls = document.querySelector('#controls');
const details = document.querySelector('#room-details');
const message = document.querySelector('#message');
const colors = ['#356754', '#765027', '#4b68a0', '#9d453b'];
const roomPattern = /^[A-Z2-9]{7}$/;
let code = (new URL(location.href).searchParams.get('room') || '').trim().toUpperCase();
let mode = code ? 'join' : 'host';
let token = readToken(code);
let game;
let route = [];
let pending = false;
let connected = true;
let pollTimer;
let shareFallback = false;

function readToken(room) {
  try { return localStorage.getItem('goose-seat-' + room); } catch { return null; }
}

function rememberToken(room, value) {
  try {
    if (value) localStorage.setItem('goose-seat-' + room, value);
    else localStorage.removeItem('goose-seat-' + room);
  } catch { /* The active tab can still play when storage is unavailable. */ }
}

function el(tag, className = '', text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(label, onClick, className = '', disabled = false) {
  const element = el('button', 'button ' + className, label);
  element.type = 'button';
  element.disabled = disabled;
  if (onClick) element.addEventListener('click', onClick);
  return element;
}

function goose(className = '') {
  const image = el('img', className);
  image.src = '/goose.png';
  image.alt = '';
  return image;
}

function say(text = '', error = false) {
  message.textContent = text;
  message.hidden = !text;
  message.classList.toggle('error', error);
}

async function request(path, body) {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = 'application/json';
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET', headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'The room could not be reached.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function getError(error) {
  return error.status ? error.message : 'Couldn’t reach the host. Check your connection and try again.';
}

const roomPath = () => '/api/rooms/' + code;

function setGame(next) {
  if (game && next.version <= game.version) return;
  if (!game || next.phase !== game.phase || JSON.stringify(next.move) !== JSON.stringify(game.move)) route = [];
  game = next;
  render();
}

function seat() {
  return game.players.findIndex((player) => player.id === game.viewer);
}

function queuePoll() {
  clearTimeout(pollTimer);
  if (token) pollTimer = setTimeout(poll, 850);
}

async function poll() {
  if (!token) return;
  try {
    const data = await request(roomPath());
    if (!connected) say();
    connected = true;
    setGame(data.game);
  } catch (error) {
    connected = false;
    if (error.status === 401 || error.status === 404) {
      rememberToken(code, null);
      token = null;
      game = null;
      render();
      say(getError(error), true);
      return;
    }
    say('Connection interrupted. Reconnecting to the room…', true);
  }
  queuePoll();
}

async function perform(type, fields = {}) {
  if (pending || !game) return;
  pending = true;
  say();
  try {
    const data = await request(roomPath() + '/act', { type, version: game.version, ...fields });
    setGame(data.game);
  } catch (error) {
    say(getError(error), true);
  } finally {
    pending = false;
  }
}

async function enter(event) {
  event.preventDefault();
  if (pending) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const solo = event.submitter?.value === 'cpu';
  const name = String(data.get('name')).trim() || (solo ? 'Player' : '');
  const joining = mode === 'join';
  const candidate = joining ? String(data.get('room')).trim().toUpperCase() : '';
  if (joining && !roomPattern.test(candidate)) return say('Enter the seven-character room code.', true);
  if (!name) return say('Enter your player name.', true);
  const savedSeat = joining && readToken(candidate);
  if (savedSeat) {
    code = candidate;
    token = savedSeat;
    const url = new URL(location.href);
    url.searchParams.set('room', code);
    history.replaceState(null, '', url);
    return poll();
  }
  pending = true;
  say();
  for (const submit of form.querySelectorAll('button[type="submit"]')) submit.disabled = true;
  try {
    const result = await request(joining ? '/api/rooms/' + candidate + '/join' : '/api/rooms', { name, solo });
    code = result.game.code;
    token = result.token;
    rememberToken(code, token);
    const url = new URL(location.href);
    url.searchParams.set('room', code);
    history.replaceState(null, '', url);
    setGame(result.game);
    queuePoll();
  } catch (error) {
    say(getError(error), true);
    for (const submit of form.querySelectorAll('button[type="submit"]')) submit.disabled = false;
  } finally {
    pending = false;
  }
}

function renderEntry() {
  let nameValue = controls.querySelector('[name="name"]')?.value || '';
  controls.replaceChildren();
  controls.append(goose('entry-art'), el('h2', '', 'Get the flock together'), el('p', '', 'A campus board game for 2–4 players. Roll, clash, and take down the landmark towers.'));
  const modes = el('div', 'mode-tabs');
  for (const [value, label] of [['host', 'Host a game'], ['join', 'Join a game']]) {
    const tab = button(label, () => {
      if (pending) return;
      mode = value;
      say();
      renderEntry();
      controls.querySelector('input')?.focus();
    }, 'quiet');
    tab.setAttribute('aria-pressed', String(mode === value));
    modes.append(tab);
  }
  const form = el('form', 'entry-form');
  if (mode === 'join') {
    form.append(field('Room code', 'room', code, 7, 'ABC2345'));
  }
  form.append(field('Your name', 'name', nameValue, 20, 'e.g. Sam'));
  const submit = button(mode === 'host' ? 'Create room' : 'Join room', null, 'primary');
  submit.type = 'submit';
  form.append(submit);
  if (mode === 'host') {
    const solo = button('Play vs CPU');
    Object.assign(solo, { type: 'submit', value: 'cpu', formNoValidate: true });
    form.append(solo);
  }
  form.addEventListener('submit', enter);
  controls.append(modes, form);
}

function field(labelText, name, value, max, placeholder) {
  const label = el('label', '', labelText);
  const input = el('input');
  Object.assign(input, { name, value, maxLength: max, placeholder, required: true, autocomplete: 'off' });
  if (name === 'room') input.autocapitalize = 'characters';
  label.append(input);
  return label;
}

function pawn(player, index) {
  const token = el('span', 'pawn');
  token.style.setProperty('--player', colors[index]);
  token.title = player.name;
  token.setAttribute('aria-hidden', 'true');
  token.append(goose(), el('b', '', String(index + 1)));
  return token;
}

function chooseSquare(square) {
  route.push(square);
  renderBoard();
  renderControls();
  const target = board.querySelector('.available') || controls.querySelector('#confirm-path');
  if (document.activeElement === document.body) target?.focus({ preventScroll: true });
  say();
}

function currentLayout() {
  return layoutFor(game ? game.layout : DEFAULT_LAYOUT);
}

function drawTrails(tiles, layout, path, choices) {
  const spots = new Map(layout.spaces.map((space) => [space.id, space]));
  const key = (a, b) => Math.min(a, b) + '-' + Math.max(a, b);
  const selected = new Set(path.slice(1).map((id, index) => key(path[index], id)));
  const offered = new Set(choices.map((id) => key(path.at(-1), id)));
  for (const [a, b] of layout.edges) {
    const from = spots.get(a);
    const to = spots.get(b);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const edge = el('i', 'trail-edge');
    edge.setAttribute('aria-hidden', 'true');
    edge.classList.toggle('selected', selected.has(key(a, b)));
    edge.classList.toggle('offered', offered.has(key(a, b)));
    edge.style.left = 100 * from.x / layout.width + '%';
    edge.style.top = 100 * from.y / layout.height + '%';
    edge.style.width = 100 * Math.hypot(dx, dy) / layout.width + '%';
    edge.style.transform = 'translateY(-50%) rotate(' + Math.atan2(dy, dx) + 'rad)';
    tiles.append(edge);
  }
}

function renderBoard() {
  const layout = currentLayout();
  const isTrail = layout.kind === 'trails';
  board.closest('.board-frame').dataset.layout = layout.kind;
  board.setAttribute('aria-label', isTrail ? 'Campus paths and junctions' : 'Nine by nine campus board');
  document.querySelector('#trail-legend').hidden = !isTrail;
  const sites = game?.landmarks || makeLandmarks();
  const players = game?.players || [];
  const movement = ['move', 'shove'].includes(game?.phase) ? game.move : null;
  const origin = movement ? players[movement.pawn].square : null;
  const choosing = movement && movement.actor === seat();
  const path = choosing ? [origin, ...route] : [];
  const choices = choosing ? legalSteps(path, movement.distance - route.length, layout) : [];
  const remaining = sites.slice(0, -1).filter((site) => site.blocks.length).length;
  document.querySelector('#objective').textContent = remaining
    ? remaining + ' outer ' + (remaining === 1 ? 'tower' : 'towers') + ' standing'
    : sites.at(-1).blocks.length ? 'Final tower open' : 'All towers down';
  const tiles = document.createDocumentFragment();
  if (isTrail) drawTrails(tiles, layout, path, choices);
  for (const { id: square, x, y } of layout.spaces) {
    const site = sites.find((entry) => entry.square === square);
    const occupants = players.filter((player) => player.square === square);
    const available = choices.includes(square);
    const classes = ['tile'];
    if (square % 2) classes.push('alt');
    if (layout.starts.includes(square)) classes.push('corner');
    if (site) classes.push('site', site.locked ? 'locked' : site.blocks.length ? 'standing' : 'ruin');
    if (available) classes.push('available');
    if (square === origin) classes.push('origin');
    const step = route.indexOf(square);
    if (step >= 0) classes.push('preview-path');
    const tile = el(available ? 'button' : 'div', classes.join(' '));
    if (isTrail) {
      tile.style.left = 100 * x / layout.width + '%';
      tile.style.top = 100 * y / layout.height + '%';
    }
    if (available) {
      tile.type = 'button';
      tile.addEventListener('click', () => chooseSquare(square));
    }
    if (step >= 0) tile.dataset.step = step + 1;
    const label = [layout.label(square)];
    if (site) {
      label.push(site.name + ' · ' + (site.locked ? 'locked' : site.blocks.length ? site.blocks.length + ' blocks' : 'destroyed'));
      if (site.blocks.length) {
        const stack = el('span', 'stack');
        stack.setAttribute('aria-hidden', 'true');
        for (const block of site.blocks) stack.append(el('i', 'piece ' + (block === 5 ? 'base' : 'upper')));
        tile.append(stack);
      } else {
        tile.append(el('span', 'site-mark', site.locked ? '×' : '–'));
      }
      tile.append(el('span', 'site-name', site.short));
    }
    if (occupants.length) {
      const row = el('span', 'pawn-row');
      occupants.forEach((player) => row.append(pawn(player, players.indexOf(player))));
      tile.append(row);
      label.push(occupants.map((player) => player.name).join(', '));
    }
    tile.title = label.join(' · ');
    tile.setAttribute('aria-label', tile.title);
    tiles.append(tile);
  }
  board.replaceChildren(tiles);
}

function inviteUrl() {
  const url = new URL('/', location.href);
  url.searchParams.set('room', code);
  return url.href;
}

async function share() {
  try {
    await navigator.clipboard.writeText(inviteUrl());
    say('Room link copied. Send it to your playtesters.');
  } catch {
    shareFallback = true;
    renderControls();
    const input = controls.querySelector('.share-fallback');
    input?.focus();
    input?.select();
  }
}

function panel(title, hint, items = []) {
  controls.replaceChildren(el('h2', '', title), el('p', '', hint));
  if (items.length) {
    const row = el('div', 'actions');
    row.append(...items);
    controls.append(row);
  }
}

function renderControls() {
  if (!game) return renderEntry();
  const you = seat();
  const players = game.players;
  const active = players[game.active];
  const yourTurn = game.active === you;
  const attack = button('Hit landmark', () => perform('attack'), 'primary');
  switch (game.phase) {
    case 'lobby': {
      const items = [button('Copy room link', share, you === 0 && players.length > 1 ? '' : 'primary')];
      if (you === 0) items.push(button('Start game', () => perform('start'), 'primary', players.length < 2));
      panel('Room ' + code, you === 0 ? 'Invite 1–3 friends. Start once everyone has joined.' : 'You’re in. The host starts the game.', items);
      if (shareFallback) {
        const input = el('input', 'share-fallback');
        Object.assign(input, { readOnly: true, value: inviteUrl() });
        input.setAttribute('aria-label', 'Room invite link');
        controls.append(input);
      }
      return;
    }
    case 'finished': {
      const winners = players.filter((player) => game.winnerIds.includes(player.id));
      panel(winners.length > 1 ? 'Shared win' : winners[0].name + ' wins!',
        winners.map((player) => player.name).join(' & ') + ' finished with ' + winners[0].points + ' points.',
        you === 0 ? [button('Play again', () => perform('rematch'), 'primary')] : []);
      return;
    }
    case 'duel': {
      const { ready, seats, number } = game.duel;
      const yours = seats.includes(you);
      const waiting = ready.includes(String(you));
      const tie = game.lastDuel?.number === number - 1 && game.lastDuel.values[0] === game.lastDuel.values[1];
      panel('Goose roll-off', tie ? 'A tie. Both geese roll again.' : 'Both dice reveal once the two geese are ready.',
        yours ? [button(waiting ? 'Waiting on the other goose' : 'Roll d6', () => perform('ready', { number }), 'primary', waiting)] : []);
      const pair = el('div', 'duel-pair');
      for (const index of seats) {
        const duelist = el('div', 'duelist');
        duelist.append(el('strong', '', players[index].name), el('span', '', ready.includes(String(index)) ? 'Die ready' : 'Waiting to roll'));
        pair.append(duelist);
      }
      controls.append(pair);
      return;
    }
    case 'duel-attack':
    case 'landed': {
      const wonDuel = game.phase === 'duel-attack';
      const attacker = wonDuel ? game.move.actor : game.active;
      const player = players[attacker];
      const site = game.landmarks.find((entry) => entry.square === player.square);
      if (attacker !== you) return panel(player.name + ' attacks', player.name + ' rolls the attack die at ' + site.name + '.');
      return panel(wonDuel ? 'You won the attack' : 'You reached ' + site.name,
        'Roll the attack die at ' + site.name + '. ' + site.blocks.length + ' blocks left.', [attack]);
    }
    case 'move':
    case 'shove': {
      const { actor, pawn: moved, distance, shove } = game.move;
      const yours = actor === you;
      const left = distance - route.length;
      const title = shove ? (yours ? 'Choose a shove' : players[actor].name + ' won the roll-off')
        : yours ? 'Choose your path' : players[actor].name + ' is moving';
      const subject = shove ? 'Move ' + players[moved].name : 'Move your goose';
      const hint = yours
        ? left ? subject + ' · ' + left + ' of ' + distance + ' spaces to go. Tap a highlighted space.' : 'Path ready. Confirm to land at ' + currentLayout().label(route.at(-1)) + '.'
        : (shove ? players[moved].name + ' is being shoved' : 'The movement die rolled ' + distance) + (shove ? ' ' + distance + ' spaces.' : '.');
      const items = [];
      if (yours) {
        const confirm = button(shove ? 'Confirm shove' : 'Confirm move', () => perform('path', { path: route }), 'primary', !!left);
        confirm.id = 'confirm-path';
        items.push(confirm, button('Undo step', () => {
          route.pop();
          renderBoard();
          renderControls();
        }, '', !route.length));
      }
      panel(title, hint, items);
      if (shove && game.lastDuel) {
        const { seats, values } = game.lastDuel;
        controls.append(el('p', 'result-line', seats.map((index, i) => players[index].name + ' rolled ' + values[i]).join(' · ')));
      }
      return;
    }
    default: {
      if (!yourTurn) return panel(active.name + '’s turn', 'Wait for ' + active.name + ' to move.');
      panel('Your turn', 'Roll a d6, then choose a path on the board.', [button('Roll to move', () => perform('roll'), 'primary')]);
    }
  }
}

function renderDetails() {
  details.hidden = !game;
  if (!game) return;
  const players = el('section', 'panel');
  const roster = el('ul', 'roster');
  game.players.forEach((player, index) => {
    const item = el('li');
    const name = el('div', 'player-name', player.name);
    const flags = [];
    if (game.viewer === player.id) flags.push('You');
    if (index === 0) flags.push('Host');
    if (player.cpu) flags.push('CPU');
    if (game.turn && game.phase !== 'finished' && index === game.active) flags.push('Current turn');
    if (flags.length) name.append(el('small', '', flags.join(' · ')));
    const score = el('span', 'score', player.points + ' pts');
    score.title = player.ones + ' one-point blocks and ' + player.bases + ' five-point blocks';
    item.append(pawn(player, index), name, score);
    roster.append(item);
  });
  players.append(el('h2', '', 'Flock'), roster);
  const feed = el('section', 'panel');
  const log = el('ol', 'log');
  for (const event of game.activity) log.append(el('li', '', event));
  feed.append(el('h2', '', 'Table log'), game.activity.length ? log : el('p', '', 'Rolls and scores appear here when the game begins.'));
  details.replaceChildren(players, feed);
}

function render() {
  renderBoard();
  renderControls();
  renderDetails();
  const announcement = document.querySelector('#announcement');
  if (game) announcement.textContent = [controls.querySelector('h2').textContent, game.activity[0]].filter(Boolean).join('. ');
  document.querySelector('#board-subtitle').textContent = game?.turn ? 'Turn ' + game.turn + ' · Room ' + code : 'University of Waterloo';
}

document.querySelector('#rules-button').addEventListener('click', () => document.querySelector('#rules').showModal());
document.querySelector('#attack-faces').textContent = ATTACK_FACES.join(', ').replace('-1', '−1');
render();
if (token) poll();
