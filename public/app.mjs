import { ATTACK_FACES, DEFAULT_LAYOUT, LANDMARKS, canStopEarly, layoutFor, legalSteps, makeLandmarks, standingLandmarkAt } from './board.mjs';
import { paintGoose } from './goose-model.mjs';
import { createSolo, openSolo, soloRequest } from './solo.mjs';
import { roomHost, teamForSeat, teamName, teamScore } from './game.mjs';

const board = document.querySelector('#board');
const boardMotion = document.querySelector('#board-motion');
const boardDraft = document.querySelector('#board-draft');
const controls = document.querySelector('#controls');
const flock = document.querySelector('#flock');
const details = document.querySelector('#room-details');
const shell = document.querySelector('.shell');
const activityButton = document.querySelector('#activity-button');
const activityDialog = document.querySelector('#activity-dialog');
const leaveDialog = document.querySelector('#leave-dialog');
const compactLayout = matchMedia('(max-width: 739px)');
const message = document.querySelector('#message');
const diceTray = document.querySelector('#dice-tray');
const onlySolo = document.querySelector('meta[name="playtest-mode"]').content === 'solo';
const gooseImage = document.querySelector('link[rel="icon"]').href;
const colors = ['#356754', '#765027', '#4b68a0', '#9d453b'];
const roomPattern = /^[A-Z2-9]{7}$/;
let code = (new URL(location.href).searchParams.get('room') || '').trim().toUpperCase();
let localSession = openSolo(code);
let mode = !onlySolo && code && !code.startsWith('SOLO') ? 'join' : 'host';
let token = localSession ? 'local' : onlySolo ? null : readToken(code);
let game;
let route = [];
let pending = false;
let connected = true;
let pollTimer;
let shareFallback = false;
let shownDice = '';
let shownRoll;
let shownDuel = 0;
let shownFinal = 0;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let motionQueue = [];
let moving = null;
let draftToSend;
let sendingDraft = false;
let leaving = false;

const pipFaces = [1, 2, 6, 5, 3, 4];
const pipSlots = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const cubeTurns = ['rotateY(0deg)', 'rotateY(-90deg)', 'rotateY(180deg)', 'rotateY(90deg)', 'rotateX(-90deg)', 'rotateX(90deg)'];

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
  image.src = gooseImage;
  image.alt = '';
  return image;
}

function say(text = '', error = false) {
  message.textContent = text;
  message.hidden = !text;
  message.classList.toggle('error', error);
}

async function request(path, body) {
  if (localSession) {
    const operation = path.slice(roomPath().length + 1);
    return soloRequest(localSession, operation, body);
  }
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

function displayedRoute() {
  if (!game?.move) return [];
  return game.move.actor === seat() ? route : game.draft?.path || [];
}

function setGame(next) {
  if (game && next.version < game.version) return;
  if (game && next.version === game.version) {
    if ((next.draft?.revision ?? 0) > (game.draft?.revision ?? 0)) {
      game.draft = next.draft;
      if (game.move?.actor !== seat()) {
        renderBoard();
        renderControls();
      }
    }
    return;
  }
  if (game && next.code === game.code && !motionPreference.matches && !document.hidden) {
    const preview = displayedRoute();
    for (const move of next.recentMoves || []) {
      if (move.serial <= game.version) continue;
      const matchesPreview = move.serial === game.version + 1 && move.seat === game.move?.pawn &&
        preview.every((space, index) => space === move.path[index + 1]);
      const unshown = matchesPreview ? move.path.slice(preview.length) : move.path;
      if (unshown.length > 1) motionQueue.push({ ...move, path: unshown });
    }
  }
  if (game?.phase === 'finished' && !next.lastRoll) {
    shownDice = '';
    shownRoll = undefined;
  }
  const previous = game;
  route = next.move?.actor === next.players.findIndex((player) => player.id === next.viewer)
    ? [...(next.draft?.path || [])] : [];
  game = next;
  render();
  playMovement();
  if (previous?.code === next.code && !document.hidden) playBoardFeedback(previous);
}

function seat() {
  return game.players.findIndex((player) => player.id === game.viewer);
}

function queuePoll() {
  clearTimeout(pollTimer);
  const watchingPath = ['move', 'shove'].includes(game?.phase) && game.move.actor !== seat();
  if (token) pollTimer = setTimeout(poll, watchingPath ? 240 : 750);
}

async function sendDraft() {
  if (sendingDraft) return;
  sendingDraft = true;
  try {
    while (draftToSend) {
      const update = draftToSend;
      draftToSend = null;
      if (update.version !== game?.version) continue;
      try {
        const data = await request(roomPath() + '/draft', update);
        setGame(data.game);
      } catch (error) {
        if (!draftToSend && update.version === game?.version && !pending && error.status !== 409) {
          say('Your route preview couldn’t reach the room. You can still confirm the move.', true);
        }
      }
    }
  } finally {
    sendingDraft = false;
  }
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

async function leaveOnlineRoom() {
  if (leaving || !game || !token) return;
  leaving = true;
  say();
  if (leaveDialog.open) leaveDialog.close();
  try {
    await request(roomPath() + '/act', { type: 'leave' });
  } catch (error) {
    if (error.status !== 401 && error.status !== 404) {
      leaving = false;
      say(getError(error), true);
      return;
    }
  }
  rememberToken(code, null);
  token = null;
  clearTimeout(pollTimer);
  location.assign('?');
}

async function enter(event) {
  event.preventDefault();
  if (pending) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const solo = onlySolo || event.submitter?.value === 'cpu';
  const name = String(data.get('name')).trim() || (solo ? 'Player' : '');
  const joining = mode === 'join';
  const teams = !joining && data.get('match-format') === 'teams';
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
    const cpuCount = teams ? 3 : Number(data.get('cpu-count'));
    let result;
    if (solo) {
      localSession = createSolo(name, cpuCount, teams);
      result = { ...soloRequest(localSession), token: 'local' };
    } else {
      result = await request(joining ? '/api/rooms/' + candidate + '/join' : '/api/rooms', joining ? { name } : { name, teams });
    }
    code = result.game.code;
    token = result.token;
    if (!solo) rememberToken(code, token);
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
  controls.append(goose('entry-art'), el('h2', '', onlySolo ? 'Play against the flock' : 'Get the flock together'),
    el('p', '', onlySolo ? 'Choose up to three CPU opponents and play right in your browser.' :
      'A campus board game for 2–4 players. Roll, clash, and take down the landmark towers.'));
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
  const format = el('select');
  if (mode === 'host') {
    const label = el('label', '', 'Match format');
    format.name = 'match-format';
    for (const [value, title] of [['individual', 'Free-for-all'], ['teams', '2v2 teams']]) {
      const option = el('option', '', title);
      option.value = value;
      format.append(option);
    }
    label.append(format);
    form.append(label);
  }
  const submit = button(mode === 'host' ? 'Create room' : 'Join room', null, 'primary');
  submit.type = 'submit';
  if (!onlySolo) form.append(submit);
  if (mode === 'host') {
    const soloOptions = el('div', 'solo-options');
    const label = el('label', '', 'CPU opponents');
    const count = el('select');
    count.name = 'cpu-count';
    for (const number of [1, 2, 3]) {
      const option = el('option', '', String(number));
      option.value = String(number);
      count.append(option);
    }
    label.append(count);
    let individualCount = count.value;
    format.addEventListener('change', () => {
      const teams = format.value === 'teams';
      if (teams) individualCount = count.value;
      count.value = teams ? '3' : individualCount;
      count.disabled = teams;
    });
    const solo = button('Play vs CPU', null, onlySolo ? 'primary' : '');
    Object.assign(solo, { type: 'submit', value: 'cpu', formNoValidate: true });
    soloOptions.append(label, solo);
    form.append(soloOptions);
  }
  form.addEventListener('submit', enter);
  if (!onlySolo) controls.append(modes);
  controls.append(form);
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

function directionBetween(from, to) {
  return Math.atan2(from.y - to.y, to.x - from.x);
}

function pawnPosition(space, layout) {
  const left = 100 * space.x / layout.width + '%';
  const top = 100 * space.y / layout.height + '%';
  if (!LANDMARKS.some((site) => site.square === space.id)) return { left, top };
  return {
    left: 'calc(' + left + ' + var(--landmark-pawn-x))',
    top: 'calc(' + top + ' + var(--landmark-pawn-y))',
  };
}

function visibleRollOff() {
  const result = game.lastDuel;
  if (!game.duel) return result;
  const { number, seats } = game.duel;
  const tied = result?.number === number - 1 && result.values[0] === result.values[1] &&
    seats.every((index, i) => index === result.seats[i]);
  return tied ? result : null;
}

function rollBesideGoose(player, index) {
  const normal = game.lastRoll;
  const duel = visibleRollOff();
  const usingDuel = !!game.duel || ['shove', 'duel-attack'].includes(game.phase) ||
    (duel?.serial ?? -1) > (normal?.serial ?? -1);
  const final = game.tiebreak || game.lastTiebreak;
  const round = final ? game.lastTiebreak : usingDuel ? duel : null;
  const result = round
    ? { kind: 'duel', value: round.values[round.seats.indexOf(index)] }
    : !final && !usingDuel && normal?.seat === index ? normal : null;
  if (result?.value === undefined) return null;

  const { kind, value } = result;
  const text = value === -1 ? '−1' : kind === 'attack' && value > 0 ? '+' + value : String(value);
  const badge = el('span', 'board-roll roll-' + kind);
  badge.dataset.value = text;
  badge.append(dieVisual({ type: kind === 'attack' ? 'attack' : 'move', value, face: result.face }));
  const die = kind === 'duel' ? 'roll-off' : kind === 'move' ? 'movement' : 'attack';
  badge.title = player.name + ' rolled ' + text + ' on the ' + die + ' die';
  return badge;
}

function boardGoose(player, index, direction) {
  const piece = el('span', 'board-pawn');
  piece.setAttribute('aria-hidden', 'true');
  piece.dataset.seat = index;
  piece.title = player.name;
  piece.style.setProperty('--player', colors[index]);
  const canvas = el('canvas');
  if (!paintGoose(canvas, direction, colors[index])) {
    piece.append(pawn(player, index));
  } else {
    piece.append(canvas, el('b', '', String(index + 1)));
  }
  const roll = rollBesideGoose(player, index);
  if (roll) piece.append(roll);
  return piece;
}

function gooseDirection(layout, player, index) {
  const start = layout.spaces.find((space) => space.id === player.headingFrom);
  const finish = layout.spaces.find((space) => space.id === player.square);
  if (start && finish) return directionBetween(start, finish);
  return index === 0 || index === 3 ? -.32 : Math.PI + .32;
}

function isInMotion(seat) {
  return moving?.seat === seat || motionQueue.some((move) => move.seat === seat);
}

function animateFeedback(element, name, frames, duration, timing) {
  return element?.animate?.(frames, {
    id: name, duration, easing: 'cubic-bezier(.23,1,.32,1)', ...timing,
  });
}

function animateAndRemove(element, name, frames, duration, timing) {
  const effect = animateFeedback(element, name, frames, duration, timing);
  if (effect) effect.finished.then(() => element.remove(), () => element.remove());
  else element.remove();
}

function visiblePiece(seat) {
  const selector = '[data-seat="' + seat + '"]';
  return board.querySelector(selector + ':not([hidden])') ??
    boardDraft.querySelector('.board-pawn' + selector) ?? boardMotion.querySelector('.board-pawn' + selector);
}

const feedbackPulse = [{ opacity: 1 }, { opacity: .58 }, { opacity: 1 }];

function playBoardFeedback(previous) {
  const roll = game.lastRoll;
  if (roll?.kind === 'attack' && roll.serial > previous.version) playAttackFeedback(roll, previous);
  const final = game.lastTiebreak;
  const duel = game.lastDuel;
  if (final && !game.tiebreak && final.number !== previous.lastTiebreak?.number) {
    game.players.forEach((player, index) => {
      if (game.winnerIds.includes(player.id)) celebrateRollOff(index);
    });
  } else if (duel?.serial > previous.version && duel.values[0] !== duel.values[1]) {
    celebrateRollOff(duel.seats[duel.values[0] > duel.values[1] ? 0 : 1]);
  }
}

function playAttackFeedback(roll, previous) {
  const gentle = motionPreference.matches;
  const player = game.players[roll.seat];
  const site = game.landmarks.find((entry) => entry.square === player.square);
  const oldSite = previous.landmarks.find((entry) => entry.square === player.square);
  const tile = board.querySelector('[data-square="' + player.square + '"]');
  const piece = visiblePiece(roll.seat);
  const canvas = piece?.querySelector('canvas');
  const chargeDuration = 290;
  const impactAt = 150;
  const charge = animateFeedback(piece, 'tower-charge', gentle ? feedbackPulse : [
    { transform: 'none', easing: 'cubic-bezier(.22,.61,.36,1)' },
    { transform: 'translate(36%, 14%) rotate(8deg) scaleY(.92)', offset: .34, easing: 'cubic-bezier(.55,.05,.85,.6)' },
    { transform: 'translate(-37%, -19%) rotate(-13deg) scaleX(1.1)', offset: impactAt / chargeDuration, easing: 'cubic-bezier(.23,1,.32,1)' },
    { transform: 'translate(-10%, -5%) rotate(-3deg)', offset: .74 },
    { transform: 'none' },
  ], chargeDuration, gentle ? undefined : { easing: 'linear' });
  if (charge && canvas && !gentle) {
    const layout = currentLayout();
    paintGoose(canvas, Math.PI * .84, colors[roll.seat]);
    const restore = () => paintGoose(canvas, gooseDirection(layout, player, roll.seat), colors[roll.seat]);
    charge.finished.then(restore, restore);
  }
  if (!tile || !site || !oldSite || oldSite.blocks.length <= site.blocks.length) return;
  const delay = !gentle && charge ? impactAt : 0;
  if (!site.blocks.length && !gentle) {
    collapseLandmark(tile, oldSite, delay);
  } else {
    const art = tile.querySelector('.site-illustration, .stack, .site-mark');
    animateFeedback(art, 'tower-hit', gentle ? feedbackPulse : [
      { translate: '0' }, { translate: '-7% 2%', rotate: '-4deg' },
      { translate: '5% 0', rotate: '3deg' }, { translate: '0', rotate: '0deg' },
    ], 225, { delay });
  }
}

function celebrateRollOff(seat) {
  const piece = visiblePiece(seat);
  if (!piece) return;
  const gentle = motionPreference.matches;
  animateFeedback(piece.querySelector('canvas, img'), 'roll-off-hop', gentle ? feedbackPulse : [
    { transform: 'none' }, { transform: 'translateY(-23%) rotate(-7deg)', offset: .4 }, { transform: 'none' },
  ], 270);
  const ring = el('span', 'roll-off-ring');
  piece.prepend(ring);
  animateAndRemove(ring, 'roll-off-ring', gentle ? [{ opacity: .9 }, { opacity: 0 }] : [
    { opacity: 1, scale: .9 }, { opacity: 0, scale: 1.45 },
  ], 280);
}

function collapseLandmark(tile, site, delay) {
  const trails = currentLayout().kind === 'trails';
  const falling = trails ? landmarkIllustration(site) : el('span', 'stack');
  falling.classList.add('falling-landmark');
  falling.setAttribute('aria-hidden', 'true');
  if (!trails) for (const block of site.blocks) falling.append(el('i', 'piece ' + (block === 5 ? 'base' : 'upper')));
  tile.prepend(falling);
  const timing = { delay, easing: 'linear', fill: 'backwards' };
  animateAndRemove(falling, 'tower-collapse', [
    { translate: '0', rotate: '0deg', scale: 1, opacity: 1 },
    { translate: '-4% 3%', rotate: '-5deg', scale: '1 .98', opacity: 1, offset: .23 },
    { translate: '4% 12%', rotate: '8deg', scale: '1 .83', opacity: .95, offset: .47 },
    { translate: '9% 46%', rotate: '17deg', scale: '.88 .32', opacity: 0 },
  ], 285, timing);
  const dust = el('span', 'tower-dust');
  dust.setAttribute('aria-hidden', 'true');
  tile.append(dust);
  animateAndRemove(dust, 'tower-dust', [
    { scale: .9, opacity: 0 },
    { scale: .9, opacity: 0, offset: .25 },
    { scale: 1.25, opacity: .95, offset: .59 },
    { scale: 2.1, opacity: 0 },
  ], 295, timing);
}

async function playMovement() {
  if (moving) return;
  const layout = currentLayout();
  if (layout.kind !== 'trails' || motionPreference.matches || document.hidden || !game) {
    motionQueue = [];
    for (const piece of board.querySelectorAll('.board-pawn[hidden]')) piece.hidden = false;
    return;
  }

  moving = motionQueue.shift();
  if (!moving) return;
  const move = moving;
  const spaces = new Map(layout.spaces.map((space) => [space.id, space]));
  const stops = move.path.map((id) => spaces.get(id));
  const goose = el('span', 'moving-goose');
  boardMotion.append(goose);
  const position = (space) => pawnPosition(space, layout);

  try {
    if (stops.some((space) => !space) || !game.players[move.seat]) return;
    for (let step = 1; step < stops.length; step++) {
      if (!game || document.hidden || motionPreference.matches) break;
      const from = stops[step - 1];
      const to = stops[step];
      goose.replaceChildren(boardGoose(game.players[move.seat], move.seat, directionBetween(from, to)));
      Object.assign(goose.style, position(to));
      if (typeof goose.animate === 'function') {
        const glide = goose.animate([position(from), position(to)], { duration: 170, easing: 'cubic-bezier(.35,.08,.48,1)' });
        await glide.finished.catch(() => {});
      }
    }
  } finally {
    goose.remove();
    moving = null;
    for (const piece of board.querySelectorAll('.board-pawn')) {
      const index = Number(piece.dataset.seat);
      piece.hidden = isInMotion(index) || boardDraft.firstElementChild?.dataset.seat === piece.dataset.seat;
    }
    if (motionQueue.length) playMovement();
  }
}

function chooseSquare(square) {
  if (pending) return;
  route.push(square);
  updateRoute();
  const target = board.querySelector('.available') || controls.querySelector('#confirm-path');
  if (document.activeElement === document.body) target?.focus({ preventScroll: true });
}

function updateRoute() {
  renderBoard();
  renderControls();
  say();
  draftToSend = { version: game.version, path: [...route] };
  sendDraft();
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

function drawScenery(tiles) {
  const scenery = el('span', 'map-scenery');
  scenery.setAttribute('aria-hidden', 'true');
  scenery.append(el('i', 'map-green west-green'), el('i', 'map-green south-green'), el('i', 'map-pond'),
    el('i', 'map-grove west'), el('i', 'map-grove north'), el('i', 'map-grove south'));
  tiles.append(scenery);
}

function drawDraftGoose(layout, movement, origin, preview) {
  let piece = boardDraft.firstElementChild;
  if (layout.kind !== 'trails' || !movement || (!preview.length && !piece)) {
    boardDraft.replaceChildren();
    return false;
  }
  if (piece && piece.dataset.seat !== String(movement.pawn)) {
    piece.remove();
    piece = null;
  }
  const player = game.players[movement.pawn];
  const end = preview.at(-1) ?? origin;
  const position = (id) => layout.spaces.find((space) => space.id === id);
  const place = (id) => Object.assign(piece.style, pawnPosition(position(id), layout));
  if (!piece) {
    piece = el('span', 'draft-goose');
    piece.dataset.seat = movement.pawn;
    piece.dataset.space = origin;
    piece.dataset.steps = 0;
    place(origin);
    boardDraft.append(piece);
    // Establish the starting position before moving the miniature.
    piece.getBoundingClientRect();
  }
  const before = Number(piece.dataset.space);
  if (before !== end || !piece.firstElementChild) {
    const from = preview.length > Number(piece.dataset.steps) ? preview.at(-2) ?? before : before;
    const direction = from === end ? gooseDirection(layout, player, movement.pawn)
      : directionBetween(position(from), position(end));
    piece.replaceChildren(boardGoose(player, movement.pawn, direction));
    piece.dataset.space = end;
    place(end);
  }
  piece.dataset.steps = preview.length;
  return true;
}

function landmarkIllustration(site) {
  const miniature = el('span', 'site-illustration');
  miniature.dataset.landmark = site.short.toLowerCase();
  miniature.setAttribute('aria-hidden', 'true');
  return miniature;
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
  const preview = movement ? displayedRoute() : [];
  const path = movement ? [origin, ...preview] : [];
  const choices = choosing ? legalSteps(path, movement.distance - preview.length, layout, movement.shove) : [];
  const hasDraftPiece = drawDraftGoose(layout, movement, origin, preview);
  const remaining = sites.slice(0, -1).filter((site) => site.blocks.length).length;
  document.querySelector('#objective').textContent = remaining
    ? remaining + ' outer ' + (remaining === 1 ? 'tower' : 'towers') + ' standing'
    : sites.at(-1).blocks.length ? 'Final tower open' : 'All towers down';
  const tiles = document.createDocumentFragment();
  if (isTrail && game?.layout !== 'trails') drawScenery(tiles);
  if (isTrail) drawTrails(tiles, layout, path, choices);
  for (const { id: square, x, y } of layout.spaces) {
    const site = sites.find((entry) => entry.square === square);
    const start = layout.starts.includes(square);
    const occupants = players.filter((player, index) => {
      const displaySquare = movement?.pawn === index && !isTrail ? preview.at(-1) ?? origin : player.square;
      return displaySquare === square;
    });
    const available = choices.includes(square);
    const classes = ['tile'];
    if (square % 2) classes.push('alt');
    if (start) classes.push('corner');
    if (isTrail && layout.neighbors(square).length > 3 && !site) classes.push('junction');
    if (site) classes.push('site', site.locked ? 'locked' : site.blocks.length ? 'standing' : 'ruin');
    if (available) classes.push('available');
    if (square === origin) classes.push('origin');
    const step = preview.indexOf(square);
    if (step >= 0) classes.push('preview-path');
    const tile = el(available ? 'button' : 'div', classes.join(' '));
    tile.dataset.square = square;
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
    if (start) {
      label.push('Starting spot');
      if (isTrail) tile.append(el('span', 'start-label', 'Start'));
    }
    if (preview.at(-1) === square) {
      const player = players[movement.pawn];
      label.push('Preview for ' + player.name);
      const roll = rollBesideGoose(player, movement.pawn);
      if (roll) label.push(roll.title);
    }
    if (site) {
      if (isTrail && (site.blocks.length || site.locked)) {
        tile.append(landmarkIllustration(site));
      }
      label.push(site.name + ' · ' + (site.locked ? 'locked' : site.blocks.length ? site.blocks.length + ' blocks' : 'destroyed'));
      const name = el('span', 'site-name', site.short);
      if (site.blocks.at(-1) === 5) {
        name.append(el('small', 'site-value', '5 pts'));
        tile.classList.add('red-exposed');
        label.push('5-point block exposed');
      }
      if (isTrail) {
        const plaque = el('span', 'site-plaque');
        plaque.append(name);
        if (site.blocks.length) {
          const stack = el('span', 'site-block-stack');
          stack.setAttribute('aria-hidden', 'true');
          for (const block of site.blocks) stack.append(el('i', 'piece ' + (block === 5 ? 'base' : 'upper')));
          tile.append(stack);
          plaque.append(el('small', 'site-status', site.blocks.length + (site.blocks.length === 1 ? ' block' : ' blocks')));
        } else {
          plaque.append(el('small', 'site-status', site.locked ? 'Locked' : 'Down'));
        }
        if (!site.locked && !site.blocks.length) tile.append(el('span', 'site-mark', '–'));
        tile.append(plaque);
      } else {
        if (site.blocks.length) {
          const stack = el('span', 'stack');
          stack.setAttribute('aria-hidden', 'true');
          for (const block of site.blocks) stack.append(el('i', 'piece ' + (block === 5 ? 'base' : 'upper')));
          tile.append(stack);
        } else {
          tile.append(el('span', 'site-mark', site.locked ? '×' : '–'));
        }
        tile.append(name);
      }
    }
    if (occupants.length) {
      const row = el('span', 'pawn-row');
      for (const player of occupants) {
        const index = players.indexOf(player);
        const piece = isTrail ? boardGoose(player, index, gooseDirection(layout, player, index)) : pawn(player, index);
        if (!isTrail) {
          piece.dataset.seat = index;
          const roll = rollBesideGoose(player, index);
          if (roll) piece.append(roll);
        }
        const roll = piece.querySelector('.board-roll');
        if (roll && !(hasDraftPiece && movement.pawn === index)) label.push(roll.title);
        piece.hidden = isTrail && (isInMotion(index) || hasDraftPiece && movement.pawn === index);
        row.append(piece);
      }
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

function dieVisual({ type, value, face, tumble, waiting }) {
  const visual = el('span', 'die-view' + (waiting ? ' waiting' : ''));
  visual.setAttribute('aria-hidden', 'true');
  const cube = el('span', 'die-cube' + (tumble ? ' tumbling' : '') + (type === 'attack' ? ' attack-cube' : ''));
  const faces = type === 'attack' ? ATTACK_FACES : pipFaces;
  const index = face ?? faces.indexOf(value ?? (type === 'attack' ? 2 : 5));
  cube.style.setProperty('--face-turn', cubeTurns[index] ?? cubeTurns[0]);
  faces.forEach((number, side) => {
    const sideElement = el('span', 'die-face face-' + side);
    if (side === index) sideElement.classList.add('rolled-face');
    if (type === 'attack') {
      sideElement.textContent = number === -1 ? '−1' : number > 0 ? '+' + number : '0';
    } else {
      for (const slot of pipSlots[number]) {
        const pip = el('i', 'die-pip');
        pip.style.setProperty('--column', slot % 3 + 1);
        pip.style.setProperty('--row', Math.floor(slot / 3) + 1);
        sideElement.append(pip);
      }
    }
    cube.append(sideElement);
  });
  visual.append(cube);
  return visual;
}

function dieCard({ title, caption, type = 'move', value, face, tumble = false, waiting = false, previous = false }) {
  const card = el('div', 'die-card' + (previous ? ' last-die' : ''));
  const visual = dieVisual({ type, value, face, tumble, waiting });
  const faceValue = value === -1 ? '−1' : value;
  const description = value === undefined ? caption : (caption ? caption + ' · ' : '') + 'Rolled ' + faceValue;
  const label = el('span', 'die-label');
  label.append(el('strong', '', title), el('small', '', description));
  card.append(visual, label);
  return card;
}

function renderDice() {
  diceTray.hidden = !game?.turn;
  if (diceTray.hidden) {
    shownDice = '';
    shownRoll = undefined;
    shownDuel = 0;
    shownFinal = 0;
    return;
  }

  const roll = game.lastRoll;
  const rollKey = (event) => event?.serial ?? (event && event.value + ':' + event.seat);
  const newRoll = roll && rollKey(roll) !== shownRoll;
  shownRoll = rollKey(roll);
  const you = seat();
  const owner = (index, die) => index === you ? 'Your ' + die : game.players[index].name + '’s ' + die;
  const duelResult = game.lastDuel;
  const duel = game.duel;
  const inClash = duel || game.phase === 'shove' && duelResult;
  const finalRound = game.tiebreak;
  const finalResult = game.lastTiebreak;
  let entries;
  if (finalRound || finalResult) {
    entries = (finalResult ?? finalRound).seats.map((index, offset) => {
      const ready = finalRound?.ready.includes(String(index));
      const caption = finalResult
        ? (finalRound ? ready ? 'Ready to reroll' : 'Previous round' : '')
        : ready ? 'Die ready' : 'Waiting to roll';
      return {
        title: game.teams ? teamName(teamForSeat(index)) + ' final die' : owner(index, 'final die'), caption,
        waiting: !finalResult, value: finalResult?.values[offset],
        tumble: !!finalResult && shownFinal !== finalResult.number,
        key: (finalResult ?? finalRound).number,
      };
    });
    if (finalResult) shownFinal = finalResult.number;
  } else if (inClash) {
    const result = visibleRollOff();
    entries = (duel ?? result).seats.map((seat, index) => ({
      title: owner(seat, 'roll-off die'),
      caption: result ? '' : duel?.ready.includes(String(seat)) ? 'Die ready' : 'Waiting to roll',
      waiting: !result, value: result?.values[index],
      tumble: !!result && shownDuel !== result.number,
      key: result?.number,
    }));
    if (result) shownDuel = result.number;
  } else {
    const actor = game.move?.actor ?? game.active;
    const site = standingLandmarkAt(game.landmarks, game.players[actor].square);
    const type = ['landed', 'duel-attack'].includes(game.phase) || game.phase === 'turn' && site ? 'attack' : 'move';
    const currentRoll = game.phase === 'move' && roll?.seat === actor && roll.kind === type ? roll : null;
    entries = game.phase === 'finished' ? [] : [{
      title: owner(actor, type === 'attack' ? 'attack die' : 'movement die'),
      caption: currentRoll ? '' : 'Ready to roll',
      type, value: currentRoll?.value, face: currentRoll?.face, key: rollKey(currentRoll),
      tumble: !!shownDice && newRoll && !!currentRoll, waiting: !currentRoll,
    }];
    if (roll && !currentRoll) {
      entries.push({
        title: 'Last roll · ' + (roll.seat === you ? 'You' : game.players[roll.seat].name),
        caption: roll.kind === 'attack' ? 'Attack' : 'Movement',
        type: roll.kind, value: roll.value, face: roll.face, key: rollKey(roll),
        tumble: !!shownDice && newRoll, previous: true,
      });
    }
  }

  const key = JSON.stringify(entries.map(({ tumble, ...entry }) => entry));
  if (key === shownDice) return;
  shownDice = key;
  diceTray.replaceChildren(...entries.map(dieCard));
}

function renderControls() {
  if (!game) return renderEntry();
  const you = seat();
  const players = game.players;
  const active = players[game.active];
  const yourTurn = game.active === you;
  const isHost = game.viewer === roomHost(game);
  const attack = button('Hit landmark', () => perform('attack'), 'primary');
  switch (game.phase) {
    case 'lobby': {
      const canStart = players.length >= (game.teams ? 4 : 2);
      const items = [button('Copy room link', share, isHost && canStart ? '' : 'primary')];
      if (isHost) items.push(button('Start game', () => perform('start'), 'primary', !canStart));
      const hint = game.teams ? '2v2 teams · ' + players.length + ' of 4 seats filled. Seats 1 and 3 play against seats 2 and 4.' :
        isHost ? 'Invite 1–3 friends. Start once everyone has joined.' : 'You’re in. The host starts the game.';
      panel('Room ' + code, hint, items);
      if (shareFallback) {
        const input = el('input', 'share-fallback');
        Object.assign(input, { readOnly: true, value: inviteUrl() });
        input.setAttribute('aria-label', 'Room invite link');
        controls.append(input);
      }
      return;
    }
    case 'tiebreak': {
      const { ready, seats, number } = game.tiebreak;
      const waiting = ready.includes(String(you));
      const score = game.teams ? teamScore(game, 0) : players[seats[0]].points;
      const participants = seats.map((index) => players[index].name).join(' and ');
      const prompt = game.teams ? participants + ' roll for their teams.' : 'Dice reveal together.';
      const reroll = game.teams ? 'Each team rolls again.' : 'Only the highlighted geese roll again.';
      const hint = game.lastTiebreak ? 'Highest roll tied. ' + reroll : 'Tied at ' + score + ' points. ' + prompt;
      panel('Final roll-off', hint, seats.includes(you)
        ? [button(waiting ? 'Waiting for the other dice' : 'Roll d6', () => perform('tie-ready', { number }), 'primary', waiting)]
        : []);
      return;
    }
    case 'finished': {
      const winners = players.filter((player) => game.winnerIds.includes(player.id));
      const team = game.teams ? teamForSeat(players.indexOf(winners[0])) : null;
      const title = game.teams ? teamName(team) + ' wins!' : winners.length > 1 ? 'Shared win' : winners[0].name + ' wins!';
      const total = game.teams ? teamScore(game, team) : winners[0].points;
      panel(title, winners.map((player) => player.name).join(' & ') + ' finished with ' + total + ' points.',
        isHost ? [button('Play again', () => perform('rematch'), 'primary')] : []);
      return;
    }
    case 'duel': {
      const { ready, seats, number } = game.duel;
      const yours = seats.includes(you);
      const waiting = ready.includes(String(you));
      const tie = game.lastDuel?.number === number - 1 && game.lastDuel.values[0] === game.lastDuel.values[1];
      panel('Goose roll-off', tie ? 'A tie. Both geese roll again.' : 'Both dice reveal once the two geese are ready.',
        yours ? [button(waiting ? 'Waiting on the other goose' : 'Roll d6', () => perform('ready', { number }), 'primary', waiting)] : []);
      return;
    }
    case 'duel-attack':
    case 'landed': {
      const wonDuel = game.phase === 'duel-attack';
      const attacker = wonDuel ? game.move.actor : game.active;
      const player = players[attacker];
      const site = game.landmarks.find((entry) => entry.square === player.square);
      if (attacker !== you) return panel(player.name + ' attacks',
        (player.cpu ? 'Getting ready to roll the attack die at ' : 'Rolling the attack die at ') + site.name + '.');
      return panel(wonDuel ? 'You won the attack' : 'You reached ' + site.name,
        'Roll the attack die at ' + site.name + '. ' + site.blocks.length + ' blocks left.', [attack]);
    }
    case 'move':
    case 'shove': {
      const { actor, pawn: moved, distance, shove } = game.move;
      const yours = actor === you;
      const left = distance - route.length;
      const layout = currentLayout();
      const stopsEarly = !!left && canStopEarly(layout, route.at(-1), shove);
      const previewStopsEarly = canStopEarly(layout, game.draft?.path.at(-1), shove);
      const stopName = shove ? 'Starting spot' : 'Dead end';
      const title = shove ? (yours ? 'Choose a shove' : players[actor].name + ' won the roll-off')
        : yours ? 'Choose your path' : players[actor].name + ' is moving';
      const subject = shove ? 'Move ' + players[moved].name : 'Move your goose';
      const steps = game.draft?.path.length ?? 0;
      const hint = yours
        ? stopsEarly ? stopName + ' reached. Confirm to stop here.'
          : left ? subject + ' · ' + left + ' of ' + distance + ' spaces to go. Tap a highlighted space.' : 'Path ready. Confirm to land at ' + layout.label(route.at(-1)) + '.'
        : steps === distance || previewStopsEarly ? 'Route ready. Waiting for confirmation.'
          : steps ? 'Planning the route · ' + steps + ' of ' + distance + ' spaces.'
            : 'Choosing a ' + distance + '-space ' + (shove ? 'shove.' : 'path.');
      const items = [];
      if (yours) {
        const confirm = button(shove ? 'Confirm shove' : 'Confirm move', () => perform('path', { path: route }), 'primary', !!left && !stopsEarly);
        confirm.id = 'confirm-path';
        items.push(confirm, button('Undo step', () => {
          if (pending) return;
          route.pop();
          updateRoute();
          controls.querySelector('.actions button:last-child:not(:disabled)')?.focus({ preventScroll: true });
        }, '', !route.length));
      }
      panel(title, hint, items);
      return;
    }
    default: {
      const site = standingLandmarkAt(game.landmarks, active.square);
      if (!yourTurn) {
        if (active.cpu) return panel(
          site ? active.name + ' eyes the tower' : active.name + ' is getting ready',
          site ? 'Preparing to roll the attack die.' : 'Preparing to roll the movement die.',
        );
        return panel('Waiting to move', 'Wait for ' + active.name + ' to roll.');
      }
      const roll = button('Roll to move', () => perform('roll'), site ? '' : 'primary');
      if (site) return panel('Landmark attack', 'You’re on ' + site.name + '. Roll the attack die or move away.', [attack, roll]);
      panel('Movement', 'Roll a d6, then choose a path on the board.', [roll]);
    }
  }
}

function renderDetails() {
  flock.hidden = !game;
  details.hidden = !game;
  activityButton.hidden = !game || !compactLayout.matches;
  if (!game) return;
  const title = el('div', 'flock-heading');
  title.append(el('h2', '', 'Flock'));
  const meta = el('div', 'flock-meta');
  if (game.turn) {
    const status = game.tiebreak ? 'Final roll-off' : game.phase === 'finished' ? 'Game over' : 'Turn ' + game.turn;
    meta.append(el('span', 'turn-number', status));
  }
  if (localSession) {
    const exit = el('a', 'button quiet exit-match', 'Exit match');
    exit.href = '?';
    meta.append(exit);
  } else {
    meta.append(button('Leave room', () => {
      if (game.phase === 'lobby' || game.phase === 'finished') leaveOnlineRoom();
      else if (!leaveDialog.open) leaveDialog.showModal();
    }, 'quiet exit-match'));
  }
  title.append(meta);
  const rosters = Array.from({ length: game.teams ? 2 : 1 }, () => el('ul', 'roster'));
  game.players.forEach((player, index) => {
    const item = el('li');
    const name = el('div', 'player-name', player.name);
    const flags = [];
    if (game.viewer === player.id) flags.push('You');
    if (player.id === roomHost(game)) flags.push('Host');
    if (player.cpu) flags.push('CPU');
    if (flags.length) name.append(el('small', 'player-role', flags.join(' · ')));
    if (game.tiebreak?.seats.includes(index)) {
      item.classList.add('in-roll-off');
      name.append(el('small', 'turn-badge', game.teams ? 'Rolling for team' : 'In roll-off'));
    } else if (game.turn && !game.tiebreak && game.phase !== 'finished' && index === game.active) {
      item.setAttribute('aria-current', 'step');
      name.append(el('small', 'turn-badge', player.id === game.viewer ? 'Your turn' : player.cpu ? 'CPU turn' : 'Playing'));
    }
    const score = el('span', 'score', player.points + ' pts');
    score.title = player.ones + ' one-point blocks and ' + player.bases + ' five-point blocks';
    item.append(pawn(player, index), name, score);
    rosters[game.teams ? teamForSeat(index) : 0].append(item);
  });
  flock.replaceChildren(title);
  if (game.teams) {
    const scoreboard = el('div', 'team-scoreboard');
    rosters.forEach((roster, team) => {
      const group = el('section', 'team-roster');
      const summary = el('div', 'team-summary');
      summary.append(el('h3', '', teamName(team)), el('strong', 'score', teamScore(game, team) + ' pts'));
      group.append(summary, roster);
      scoreboard.append(group);
    });
    flock.append(scoreboard);
  } else {
    flock.append(rosters[0]);
  }
  const feed = el('section', 'panel');
  const log = el('ol', 'log');
  for (const event of game.activity) log.append(el('li', '', event));
  feed.append(el('h2', 'log-title', 'Table log'), game.activity.length ? log : el('p', '', 'Rolls and scores appear here when the game begins.'));
  details.replaceChildren(feed);
}

function placeRoomDetails() {
  if (!compactLayout.matches && activityDialog.open) activityDialog.close();
  const parent = compactLayout.matches ? activityDialog : shell;
  if (details.parentElement !== parent) parent.append(details);
  activityButton.hidden = !game || !compactLayout.matches;
}

function render() {
  renderBoard();
  renderControls();
  renderDice();
  renderDetails();
  const announcement = document.querySelector('#announcement');
  if (game) {
    const active = game.players[game.active];
    const turn = !game.turn || game.tiebreak ? '' : game.phase === 'finished' ? 'Game over' :
      active.id === game.viewer ? 'Your turn' : active.name + '’s turn';
    announcement.textContent = [turn, controls.querySelector('h2').textContent, game.activity[0]].filter(Boolean).join('. ');
  }
  document.querySelector('#board-subtitle').textContent = game?.turn ? 'Room ' + code : 'University of Waterloo';
}

document.querySelector('#rules-button').addEventListener('click', () => document.querySelector('#rules').showModal());
activityButton.addEventListener('click', () => activityDialog.showModal());
document.querySelector('#confirm-leave').addEventListener('click', leaveOnlineRoom);
compactLayout.addEventListener('change', placeRoomDetails);
placeRoomDetails();
document.querySelector('#attack-faces').textContent = ATTACK_FACES.join(', ').replace('-1', '−1');
render();
if (token) poll();
