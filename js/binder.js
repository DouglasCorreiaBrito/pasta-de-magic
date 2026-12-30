const POCKETS_PER_PAGE = 9;
const FLIP_MS = 620;
const LIGA_URL = 'https://www.ligamagic.com.br/?view=cards/card&card=';
const SOUND_KEY = 'pasta:som';

const RARITIES = { common: 'Comum', uncommon: 'Incomum', rare: 'Rara', mythic: 'Mítica', special: 'Especial', bonus: 'Bônus' };
const LANGUAGES = { en: 'Inglês', pt: 'Português', es: 'Espanhol', fr: 'Francês', de: 'Alemão', it: 'Italiano', ja: 'Japonês' };

// Dentro de um grupo vale qualquer opção marcada. Entre grupos, a carta precisa atender a todos.
const FILTERS = [
  {
    key: 'type',
    title: 'Tipo',
    options: { creature: 'Criatura', instant: 'Instantânea', sorcery: 'Feitiço', artifact: 'Artefato', enchantment: 'Encantamento', planeswalker: 'Planeswalker', land: 'Terreno', battle: 'Batalha' },
    matches: (card, type) => card.types.includes(type),
  },
  {
    key: 'color',
    title: 'Cor',
    options: { W: 'Branco', U: 'Azul', B: 'Preto', R: 'Vermelho', G: 'Verde', C: 'Incolor', M: 'Multicolorida' },
    matches: (card, color) => {
      if (color === 'C') return card.colors.length === 0;
      if (color === 'M') return card.colors.length > 1;
      return card.colors.includes(color);
    },
  },
  {
    key: 'rarity',
    title: 'Raridade',
    options: RARITIES,
    matches: (card, rarity) => card.rarity === rarity,
  },
];

const $ = (id) => document.getElementById(id);
const book = $('book');
const indicator = $('indicator');
const prevButton = $('prev');
const nextButton = $('next');
const soundButton = $('sound');

const mobile = matchMedia('(max-width: 767px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let allCards = [];
let cards = []; // as cartas que passam nos filtros, na ordem da pasta
// Chave para mostrar as etiquetas de preço e o carrinho. Desligada por enquanto: o código
// continua aqui e os dados em data/prices.json também. Para voltar, troque por true.
const SHOW_SALES = false;

let prices = {}; // data/prices.json: preço de venda de cada carta (opcional)
const cart = new Map(); // chave da carta (edição/número) -> unidades no carrinho

const money = (value) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cardKey = (card) => `${card.set}/${card.collector_number}${card.foil ? '/foil' : ''}`;
const priceOf = (card) => prices.itens?.[cardKey(card)] ?? null;
let pageCount = 0;
let leafCount = 0; // a capa é a folha 0

// O estado é a página em foco: 0 é a pasta fechada, 1..pageCount são as páginas.
// Páginas ímpares ficam à direita da lombada, pares à esquerda.
let page = 0;

const leaves = new Map();
let flipsRunning = 0;
let topLayer = 1000;

// Quantas folhas já viraram para mostrar a página p.
const spreadOf = (p) => (p === 0 ? 0 : Math.floor(p / 2) + 1);

// Modelo das folhas

function restingLayer(index, turned) {
  return turned ? index + 1 : leafCount - index + 1;
}

function createPocket(card) {
  if (!card) {
    const empty = document.createElement('div');
    empty.className = 'pocket';
    return empty;
  }

  const pocket = document.createElement('button');
  pocket.type = 'button';
  pocket.className = 'pocket';
  pocket.dataset.index = cards.indexOf(card);
  pocket.setAttribute('aria-label', `Ampliar ${displayName(card)}`);
  pocket.classList.toggle('in-cart', cart.has(cardKey(card)));

  const frame = document.createElement('span');
  frame.className = 'card';

  const image = document.createElement('img');
  image.alt = '';
  image.decoding = 'async';
  image.draggable = false;
  image.addEventListener('load', () => frame.classList.add('is-loaded'), { once: true });
  image.src = card.images[0];
  frame.append(image);

  if (card.foil) {
    const foil = document.createElement('span');
    foil.className = 'foil-layer';
    frame.append(foil);
  }
  pocket.append(frame);

  if (card.qty > 1) {
    const qty = document.createElement('span');
    qty.className = 'qty';
    qty.textContent = `×${card.qty}`;
    pocket.append(qty);
  }

  const price = priceOf(card);
  if (price) {
    const tag = document.createElement('span');
    tag.className = 'price-tag';
    tag.textContent = money(price.venda);
    pocket.append(tag);
  }
  return pocket;
}

function createSheet(pageNumber, side) {
  const sheet = document.createElement('div');
  sheet.className = `face face-${side} sheet`;
  const start = (pageNumber - 1) * POCKETS_PER_PAGE;
  for (let slot = 0; slot < POCKETS_PER_PAGE; slot += 1) {
    const pocket = createPocket(cards[start + slot]);
    pocket.style.setProperty('--slot', slot);
    sheet.append(pocket);
  }
  return sheet;
}

function createCover() {
  const front = document.createElement('div');
  front.className = 'face face-front cover-front';
  front.innerHTML = `
    <span class="cover-stitch"></span>
    <h1 class="cover-title"><span class="cover-dots"><i></i><i></i><i></i><i></i><i></i></span>Pasta de Magic<small>Toque para abrir</small></h1>`;

  const inside = document.createElement('div');
  inside.className = 'face face-back cover-inside';
  const paragraph = document.createElement('p');
  paragraph.textContent = collectionSummary();
  inside.append(paragraph);

  return [front, inside];
}

function createLeaf(index) {
  const leaf = document.createElement('div');
  leaf.className = index === 0 ? 'leaf leaf-cover' : 'leaf';
  leaf.append(...(index === 0 ? createCover() : [createSheet(index * 2 - 1, 'front'), createSheet(index * 2, 'back')]));

  const turned = index < spreadOf(page);
  leaf.classList.toggle('turned', turned);
  leaf.style.zIndex = restingLayer(index, turned);
  book.append(leaf);
  leaves.set(index, leaf);
  return leaf;
}

// Mantém no DOM só as folhas perto da atual, para a coleção real não pesar.
function syncLeaves() {
  const spread = spreadOf(page);
  const first = Math.max(0, spread - 3);
  const last = Math.min(leafCount - 1, spread + 2);

  for (let index = first; index <= last; index += 1) {
    if (!leaves.has(index)) createLeaf(index);
  }
  if (flipsRunning === 0) {
    for (const [index, leaf] of leaves) {
      if (index < first || index > last) {
        leaf.remove();
        leaves.delete(index);
      }
    }
  }
}

function turnLeaf(index, turned) {
  const leaf = leaves.get(index) ?? createLeaf(index);
  leaf.getBoundingClientRect(); // garante que a folha recém-criada anime

  flipsRunning += 1;
  topLayer += 1;
  leaf.style.zIndex = topLayer;
  leaf.classList.add('flipping');
  leaf.classList.toggle('turned', turned);
  playFlip();

  setTimeout(() => {
    // Se a folha foi virada de volta no meio do caminho, a última virada é quem assenta.
    if (leaf.classList.contains('turned') === turned) {
      leaf.classList.remove('flipping');
      leaf.style.zIndex = restingLayer(index, turned);
    }
    flipsRunning -= 1;
    if (flipsRunning === 0) syncLeaves();
  }, reducedMotion.matches ? 0 : FLIP_MS);
}

// Navegação

function goTo(target) {
  const next = Math.max(0, Math.min(pageCount, target));
  if (next === page) return;

  const from = spreadOf(page);
  const to = spreadOf(next);
  page = next;
  syncLeaves();

  if (to > from) for (let index = from; index < to; index += 1) turnLeaf(index, true);
  if (to < from) for (let index = from - 1; index >= to; index -= 1) turnLeaf(index, false);

  render();
}

function step(direction) {
  if (mobile.matches) return goTo(page + direction);

  const spread = spreadOf(page);
  if (direction > 0) {
    const target = page === 0 ? 1 : spread * 2;
    if (target <= pageCount) goTo(target);
  } else {
    goTo(spread <= 2 ? spread - 1 : (spread - 2) * 2);
  }
}

function canStep(direction) {
  if (direction < 0) return page > 0;
  return mobile.matches ? page < pageCount : page === 0 || spreadOf(page) * 2 <= pageCount;
}

function indicatorText() {
  if (page === 0) return 'Capa';
  if (cards.length === 0) return 'Nenhuma carta';
  if (mobile.matches) return `Página ${page} de ${pageCount}`;

  const spread = spreadOf(page);
  const left = (spread - 1) * 2;
  const right = spread * 2 - 1;
  const visible = [left, right].filter((p) => p >= 1 && p <= pageCount);
  return visible.length === 2
    ? `Páginas ${visible[0]}–${visible[1]} de ${pageCount}`
    : `Página ${visible[0]} de ${pageCount}`;
}

function render() {
  const side = page % 2 === 1 ? 'right' : 'left';
  book.dataset.view = page === 0 ? 'closed' : side;

  indicator.textContent = indicatorText();
  prevButton.disabled = !canStep(-1);
  nextButton.disabled = !canStep(1);

  // Tira do Tab e dos leitores de tela o que está escondido atrás de outras folhas.
  const spread = spreadOf(page);
  for (const [index, leaf] of leaves) {
    const [front, back] = leaf.children;
    front.inert = index !== spread || (mobile.matches && side === 'left');
    back.inert = index !== spread - 1 || (mobile.matches && side === 'right');
  }
}

// Filtros

const filterPanel = $('filters');
const filterClear = $('filterClear');
const filterBadge = $('filterBadge');
const activeFilters = new Map(FILTERS.map(({ key }) => [key, new Set()]));
let filtersClosedAt = 0;

function passesFilters(card) {
  return FILTERS.every(({ key, matches }) => {
    const selected = activeFilters.get(key);
    return selected.size === 0 || [...selected].some((value) => matches(card, value));
  });
}

function rebuildBook(targetPage) {
  for (const leaf of leaves.values()) leaf.remove();
  leaves.clear();

  pageCount = Math.max(1, Math.ceil(cards.length / POCKETS_PER_PAGE));
  leafCount = 1 + Math.ceil(pageCount / 2);
  page = targetPage;
  $('endNote').textContent = `Fim da pasta. ${collectionSummary()}`;

  syncLeaves();
  render();
}

let reflowTimer = 0;

function playReflow() {
  if (reducedMotion.matches) return;
  clearTimeout(reflowTimer);
  book.classList.remove('reflowing');
  book.getBoundingClientRect(); // reinicia a animação
  book.classList.add('reflowing');
  reflowTimer = setTimeout(() => book.classList.remove('reflowing'), 600);
}

function updateFilterSummary() {
  const selected = [...activeFilters.values()].reduce((sum, values) => sum + values.size, 0);

  filterBadge.textContent = selected;
  filterBadge.hidden = selected === 0;
  filterClear.hidden = selected === 0;
  $('filterToggle').setAttribute('aria-label', selected ? `Filtrar cartas, ${selected} ativos` : 'Filtrar cartas');

  $('filterCount').textContent = cards.length === 0
    ? 'Nenhuma carta com esses filtros'
    : `${cards.length} de ${allCards.length} cartas`;
}

function applyFilters() {
  const wasClosed = page === 0;
  cards = allCards.filter(passesFilters);

  // Sempre recomeça da primeira página: a anterior pode nem existir mais.
  rebuildBook(wasClosed ? 0 : 1);
  if (wasClosed) goTo(1);
  else playReflow();

  updateFilterSummary();
}

function toggleFilter(chip, key, value) {
  const selected = activeFilters.get(key);
  const on = !selected.has(value);
  if (on) selected.add(value);
  else selected.delete(value);

  chip.setAttribute('aria-pressed', String(on));
  applyFilters();
}

function createChip({ key, title }, value, label) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.setAttribute('aria-pressed', 'false');

  if (key === 'color') {
    const dot = document.createElement('span');
    dot.className = 'chip-dot';
    dot.dataset.color = value;
    chip.append(dot);
  }
  chip.append(label);
  chip.title = `${title}: ${label}`;
  chip.addEventListener('click', () => toggleFilter(chip, key, value));
  return chip;
}

// Só oferece opções que existem na coleção, para nenhum filtro dar em pasta vazia sozinho.
function buildFilters() {
  const groups = FILTERS.map((filter) => {
    const present = Object.entries(filter.options)
      .filter(([value]) => allCards.some((card) => filter.matches(card, value)));
    if (present.length === 0) return null;

    const group = document.createElement('div');
    group.className = 'filter-group';
    const heading = document.createElement('h2');
    heading.textContent = filter.title;
    const chips = document.createElement('div');
    chips.className = 'filter-chips';
    chips.append(...present.map(([value, label]) => createChip(filter, value, label)));
    group.append(heading, chips);
    return group;
  });
  $('filterGroups').replaceChildren(...groups.filter(Boolean));
}

// Som da folha: ruído filtrado gerado na hora, sem arquivo de áudio.

let audio = null;
let noise = null;
let soundOn = readSoundPreference();

function readSoundPreference() {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

function setSound(on) {
  soundOn = on;
  soundButton.setAttribute('aria-pressed', String(on));
  soundButton.setAttribute('aria-label', on ? 'Desligar som da folha' : 'Ligar som da folha');
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // Sem armazenamento a escolha só vale até recarregar.
  }
}

function crinkle(at, duration, peak, fromHz, toHz) {
  const source = audio.createBufferSource();
  source.buffer = noise;

  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = .9;
  filter.frequency.setValueAtTime(fromHz, at);
  filter.frequency.exponentialRampToValueAtTime(toHz, at + duration);

  const gain = audio.createGain();
  gain.gain.setValueAtTime(.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + duration * .25);
  gain.gain.exponentialRampToValueAtTime(.0001, at + duration);

  source.connect(filter).connect(gain).connect(audio.destination);
  source.start(at, Math.random() * .3, duration);
}

function playFlip() {
  if (!soundOn) return;
  const AudioEngine = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioEngine) return;

  if (!audio) {
    audio = new AudioEngine();
    noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
  }
  audio.resume();

  const now = audio.currentTime;
  crinkle(now, .26, .16, 3200, 1100);
  crinkle(now + .42, .2, .22, 1500, 500);
}

// Carta ampliada

const zoom = $('zoom');
const zoomCard = $('zoomCard');
const zoomInfo = $('zoomInfo');
const zoomFlip = $('zoomFlip');
let zoomSource = null;
let zoomClosing = false;
let zoomedCard = null;

function displayName(card) {
  return card.printed_name ?? card.name.split(' // ')[0];
}

function zoomFromSource() {
  const from = zoomSource.getBoundingClientRect();
  const to = zoomCard.getBoundingClientRect();
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const y = from.top + from.height / 2 - (to.top + to.height / 2);
  return `translate(${x}px, ${y}px) scale(${from.width / to.width})`;
}

function openZoom(card, source) {
  const original = card.name.split(' // ')[0];
  const double = card.images.length > 1;

  $('zoomFront').src = card.images[0];
  $('zoomFront').alt = displayName(card);
  $('zoomBack').src = double ? card.images[1] : '';
  $('zoomBack').alt = double ? `${displayName(card)}, verso` : '';
  $('zoomName').textContent = displayName(card);
  $('zoomOriginal').textContent = card.printed_name && card.printed_name !== original ? original : '';

  const facts = [
    ['Edição', card.set_name],
    ['Número', `${card.set.toUpperCase()} ${card.collector_number}`],
    ['Raridade', RARITIES[card.rarity] ?? card.rarity],
    ['Idioma', LANGUAGES[card.lang] ?? card.lang.toUpperCase()],
    ['Acabamento', card.foil ? 'Foil' : 'Normal'],
    ['Quantidade', card.qty],
  ];
  const price = priceOf(card);
  if (price) {
    const day = prices.atualizado.split('-').reverse().join('/');
    facts.push(['À venda por', money(price.venda)]);
    facts.push([`Menor na Liga em ${day}`, money(price.liga)]);
  }
  $('zoomFacts').replaceChildren(...facts.flatMap(([label, value]) => {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    return [term, detail];
  }));

  $('priceLink').href = LIGA_URL + encodeURIComponent(original).replace(/%20/g, '+');

  zoomCard.classList.remove('flipped');
  zoomCard.classList.toggle('is-foil', card.foil);
  zoomCard.classList.toggle('is-double', double);
  zoomFlip.hidden = !double;

  zoomedCard = card;
  updateZoomCart();

  zoomSource = source;
  zoom.showModal();

  if (!reducedMotion.matches) {
    zoomCard.animate(
      [{ transform: zoomFromSource() }, { transform: 'none' }],
      { duration: 340, easing: 'cubic-bezier(.2, .8, .2, 1)' },
    );
    zoomInfo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: 'ease-out' });
  }
}

async function closeZoom() {
  if (zoomClosing || !zoom.open) return;
  zoomClosing = true;

  if (!reducedMotion.matches) {
    zoomCard.classList.remove('flipped');
    zoomInfo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
    const out = zoomCard.animate(
      [{ transform: 'none' }, { transform: zoomFromSource() }],
      { duration: 240, easing: 'ease-in', fill: 'forwards' },
    );
    await out.finished;
    out.cancel();
    zoomInfo.getAnimations().forEach((animation) => animation.cancel());
  }

  zoom.close();
  zoomSource?.focus({ preventScroll: true });
  zoomClosing = false;
}

function trackFoil(event, element) {
  const box = element.getBoundingClientRect();
  element.style.setProperty('--mx', ((event.clientX - box.left) / box.width).toFixed(3));
  element.style.setProperty('--my', ((event.clientY - box.top) / box.height).toFixed(3));
}

// Eventos

let swipeStart = null;
let swiped = false;

book.addEventListener('pointerdown', (event) => {
  swipeStart = { x: event.clientX, y: event.clientY };
  swiped = false;
});

book.addEventListener('pointerup', (event) => {
  if (!swipeStart) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    swiped = true;
    step(dx < 0 ? 1 : -1);
  }
});

book.addEventListener('click', (event) => {
  if (swiped) {
    swiped = false;
    return;
  }

  // O clique fora que fecha o painel de filtros não deve virar a página também.
  if (performance.now() - filtersClosedAt < 300) return;

  const pocket = event.target.closest('button.pocket');
  if (pocket) {
    openZoom(cards[Number(pocket.dataset.index)], pocket);
    return;
  }

  if (page === 0 || mobile.matches) return step(1);
  const box = book.getBoundingClientRect();
  step(event.clientX < box.left + box.width / 2 ? -1 : 1);
});

book.addEventListener('pointermove', (event) => {
  const foil = event.target.closest('.pocket')?.querySelector('.foil-layer');
  if (foil) trackFoil(event, foil.parentElement);
});

zoomCard.addEventListener('pointermove', (event) => trackFoil(event, zoomCard));

filterPanel.addEventListener('beforetoggle', (event) => {
  if (event.newState === 'closed') filtersClosedAt = performance.now();
});

filterClear.addEventListener('click', () => {
  activeFilters.forEach((values) => values.clear());
  filterPanel.querySelectorAll('.chip').forEach((chip) => chip.setAttribute('aria-pressed', 'false'));
  applyFilters();
});

prevButton.addEventListener('click', () => step(-1));
nextButton.addEventListener('click', () => step(1));
soundButton.addEventListener('click', () => setSound(!soundOn));

document.addEventListener('keydown', (event) => {
  if (zoom.open) return;
  if (event.key === 'ArrowRight') step(1);
  if (event.key === 'ArrowLeft') step(-1);
});

zoom.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeZoom();
});

zoom.addEventListener('click', (event) => {
  if (event.target === zoom || event.target.classList.contains('zoom-layout')) closeZoom();
});

$('zoomClose').addEventListener('click', closeZoom);
zoomFlip.addEventListener('click', () => zoomCard.classList.toggle('flipped'));

mobile.addEventListener('change', render);

// Carrinho: quem visita soma o que quer levar. Não há pagamento: o total é só uma conta,
// e a lista pode ser copiada para combinar a compra com quem vende.

const CART_KEY = 'pasta:carrinho';
const cartPanel = $('cart');
const cartBadge = $('cartBadge');
const cartList = $('cartList');
const cartText = $('cartText');
const cartMessage = $('cartMessage');
const zoomCartBox = $('zoomCart');
const zoomAdd = $('zoomAdd');
const zoomStepper = $('zoomStepper');

const cardByKey = (key) => allCards.find((card) => cardKey(card) === key);
const cents = (card) => Math.round(priceOf(card).venda * 100);

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) ?? '{}');
    for (const [key, qty] of Object.entries(saved)) {
      const card = cardByKey(key);
      if (card && priceOf(card) && Number.isInteger(qty) && qty > 0) cart.set(key, Math.min(qty, card.qty));
    }
  } catch {
    // Sem armazenamento o carrinho vale só para esta visita.
  }
}

function saveCart() {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(Object.fromEntries(cart)));
  } catch {
    // Idem: continua funcionando, só não lembra na próxima visita.
  }
}

function setQty(card, qty) {
  const next = Math.max(0, Math.min(qty, card.qty));
  if (next === 0) cart.delete(cardKey(card));
  else cart.set(cardKey(card), next);
  saveCart();
  renderCart();
}

function cartEntries() {
  return [...cart].map(([key, qty]) => ({ card: cardByKey(key), qty })).filter((entry) => entry.card);
}

function cartTotalCents() {
  return cartEntries().reduce((sum, { card, qty }) => sum + cents(card) * qty, 0);
}

function stepper(card, qty) {
  const box = document.createElement('div');
  box.className = 'stepper';

  const minus = document.createElement('button');
  minus.type = 'button';
  minus.textContent = '−';
  minus.setAttribute('aria-label', `Tirar uma unidade de ${displayName(card)}`);
  minus.addEventListener('click', () => setQty(card, qty - 1));

  const value = document.createElement('span');
  value.textContent = qty;

  const plus = document.createElement('button');
  plus.type = 'button';
  plus.textContent = '+';
  plus.disabled = qty >= card.qty;
  plus.setAttribute('aria-label', `Pôr mais uma unidade de ${displayName(card)}`);
  plus.addEventListener('click', () => setQty(card, qty + 1));

  box.append(minus, value, plus);
  return box;
}

function cartRow({ card, qty }) {
  const row = document.createElement('li');
  row.className = 'cart-item';

  const thumb = document.createElement('img');
  thumb.className = 'cart-thumb';
  thumb.src = card.images[0];
  thumb.alt = '';

  const text = document.createElement('div');
  text.className = 'cart-info';
  const name = document.createElement('strong');
  name.textContent = displayName(card);
  if (card.foil) {
    const foil = document.createElement('span');
    foil.className = 'cart-foil';
    foil.textContent = 'foil';
    name.append(' ', foil);
  }
  const sub = document.createElement('small');
  sub.textContent = `${card.set_name} · ${money(priceOf(card).venda)} cada`;
  text.append(name, sub);

  const side = document.createElement('div');
  side.className = 'cart-side';
  const line = document.createElement('strong');
  line.className = 'cart-line';
  line.textContent = money((cents(card) * qty) / 100);
  side.append(line, stepper(card, qty));

  row.append(thumb, text, side);
  return row;
}

function renderCart() {
  const entries = cartEntries();
  const units = entries.reduce((sum, { qty }) => sum + qty, 0);

  cartBadge.hidden = units === 0;
  cartBadge.textContent = units;
  $('cartToggle').setAttribute('aria-label', units ? `Carrinho, ${units} ${units === 1 ? 'carta' : 'cartas'}` : 'Carrinho');

  cartList.replaceChildren(...entries.map(cartRow));
  $('cartEmpty').hidden = entries.length > 0;
  $('cartFooter').hidden = entries.length === 0;
  $('cartTotal').textContent = money(cartTotalCents() / 100);
  if (entries.length === 0) {
    cartText.hidden = true;
    cartMessage.textContent = '';
  }

  book.querySelectorAll('button.pocket').forEach((pocket) => {
    pocket.classList.toggle('in-cart', cart.has(cardKey(cards[Number(pocket.dataset.index)])));
  });
  updateZoomCart();
}

function updateZoomCart() {
  const card = zoomedCard;
  const price = card && priceOf(card);
  zoomCartBox.hidden = !price;
  if (!price) return;

  const qty = cart.get(cardKey(card)) ?? 0;
  zoomAdd.hidden = qty > 0;
  zoomStepper.hidden = qty === 0;
  zoomAdd.textContent = `Adicionar ao carrinho · ${money(price.venda)}`;
  $('zoomQty').textContent = card.qty > 1 ? `${qty} de ${card.qty}` : '1 no carrinho';
  $('zoomPlus').disabled = qty >= card.qty;
  $('zoomMinus').setAttribute('aria-label', qty === 1 ? 'Tirar do carrinho' : 'Tirar uma unidade');
}

function cartAsText() {
  const lines = cartEntries().map(({ card, qty }) => {
    const detail = `${card.set_name} ${card.set.toUpperCase()} ${card.collector_number}${card.foil ? ', foil' : ''}`;
    return `${qty}x ${displayName(card)} (${detail}) - ${money((cents(card) * qty) / 100)}`;
  });
  return `${lines.join('\n')}\nTotal: ${money(cartTotalCents() / 100)}`;
}

async function copyCart() {
  const text = cartAsText();
  try {
    await navigator.clipboard.writeText(text);
    cartText.hidden = true;
    cartMessage.textContent = 'Lista copiada.';
  } catch {
    // Alguns navegadores recusam a cópia: mostra o texto já selecionado.
    cartText.value = text;
    cartText.hidden = false;
    cartText.select();
    cartMessage.textContent = 'Não consegui copiar sozinho. Copie o texto acima.';
  }
}

zoomAdd.addEventListener('click', () => setQty(zoomedCard, 1));
$('zoomPlus').addEventListener('click', () => setQty(zoomedCard, (cart.get(cardKey(zoomedCard)) ?? 0) + 1));
$('zoomMinus').addEventListener('click', () => setQty(zoomedCard, (cart.get(cardKey(zoomedCard)) ?? 0) - 1));
$('cartCopy').addEventListener('click', copyCart);
$('cartClear').addEventListener('click', () => {
  cart.clear();
  saveCart();
  renderCart();
});
cartPanel.addEventListener('beforetoggle', (event) => {
  if (event.newState === 'closed') filtersClosedAt = performance.now();
});

// Início

function collectionSummary() {
  if (cards.length < allCards.length) return `Filtro ativo: ${cards.length} de ${allCards.length} cartas.`;

  const total = cards.reduce((sum, card) => sum + card.qty, 0);
  const kinds = cards.length === 1 ? '1 carta diferente' : `${cards.length} cartas diferentes`;
  const pages = pageCount === 1 ? '1 página' : `${pageCount} páginas`;
  return `${total} ${total === 1 ? 'carta' : 'cartas'} na coleção, ${kinds}, em ${pages}.`;
}

async function start() {
  setSound(soundOn);

  try {
    const response = await fetch('data/cards.json');
    if (!response.ok) throw new Error(String(response.status));
    allCards = await response.json();
    cards = allCards;
  } catch {
    const message = $('statusMessage');
    message.textContent = 'Não consegui carregar a coleção. Se abriu o arquivo direto do disco, use um servidor local (veja o README).';
    message.hidden = false;
    book.hidden = true;
    return;
  }

  // Sem preços carregados não há etiqueta, nem "À venda por", nem botão de carrinho no zoom.
  $('cartToggle').hidden = !SHOW_SALES;
  if (SHOW_SALES) {
    try {
      const response = await fetch('data/prices.json');
      if (response.ok) prices = await response.json();
    } catch {
      // Sem preços a pasta funciona do mesmo jeito, só sem as tags.
    }
  }

  loadCart();
  buildFilters();
  rebuildBook(0);
  updateFilterSummary();
  renderCart();
}

start();
