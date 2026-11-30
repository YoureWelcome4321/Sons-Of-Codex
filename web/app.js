'use strict';

const form = document.querySelector('#request-form');
const categoryButtons = [...document.querySelectorAll('[data-category]')];
const vmFields = document.querySelector('#vm');
const purchaseFields = document.querySelector('#purchase');
const softwareField = document.querySelector('#software');
const vmEstimate = document.querySelector('#vm-estimate');
const purchaseEstimate = document.querySelector('#purchase-estimate');
const currency = new Intl.NumberFormat('ru-RU', {style: 'currency', currency: 'RUB'});
const rateFormat = new Intl.NumberFormat('ru-RU', {minimumFractionDigits: 3, maximumFractionDigits: 3});
const wholeNumberFields = ['year', 'vcpu', 'ram_gb', 'hdd_gb', 'quantity', 'quarter'];
const quoteFields = ['year', 'vcpu', 'ram_gb', 'hdd_gb'];
const examples = {
  vm: {
    year: 2027, title: 'ВМ для тестового стенда', vcpu: 4, ram_gb: 16, hdd_gb: 100,
    starts_on: '2027-02-01', ends_on: '2027-06-30', justification: 'Развернуть тестовое окружение для команды разработки.',
  },
  equipment: {
    year: 2027, title: 'Дополнительный монитор', quantity: 2, quarter: 2,
    recipients: '', justification: 'Оснастить два рабочих места для тестирования интерфейсов.',
  },
  software: {
    year: 2027, title: 'Лицензии редактора диаграмм', quantity: 3, quarter: 1,
    software_action: 'renew', recipients: '', justification: 'Продлить доступ для аналитиков проекта.',
  },
};

let category = 'vm';
let pendingQuote;
let quoteGeneration = 0;

function dataFromForm() {
  const data = {category, ...Object.fromEntries(new FormData(form))};
  for (const key of wholeNumberFields) {
    if (Object.hasOwn(data, key)) data[key] = data[key] === '' ? null : Number(data[key]);
  }
  return data;
}

async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Не удалось выполнить запрос.');
  return result;
}

function renderQuote(quote) {
  const total = document.querySelector('#total');
  const period = document.querySelector('#period');
  const rows = document.querySelector('#estimate-rows');
  const note = document.querySelector('#tariff-note');
  const available = document.querySelector('#availability');
  const shortages = document.querySelector('#shortages');

  total.textContent = quote.total_kopecks === null ? 'Тариф не задан' : currency.format(quote.total_kopecks / 100);
  period.textContent = {month: 'в месяц', year: 'в год'}[quote.tariff?.period] ?? '';
  document.querySelector('#tariff-period').textContent = quote.tariff ?
    'Ставки из опросника на ' + quote.tariff.planning_year + ' год' : 'Для выбранного года нет ставок';
  note.textContent = quote.tariff ? 'Месячный период принят для демонстрации.' :
    'Остатки в пуле доступны отдельно от расчёта стоимости.';
  rows.replaceChildren(...quote.lines.map((line) => {
    const row = document.createElement('tr');
    [line.label, line.rate_millirubles, line.line_millirubles].forEach((value, index) => {
      const cell = document.createElement(index ? 'td' : 'th');
      if (index === 0) cell.scope = 'row';
      cell.textContent = index === 0 ? value : value === null ? '—' : rateFormat.format(value / 1000);
      row.append(cell);
    });
    return row;
  }));
  const missing = quote.lines.filter((line) => line.shortage > 0);
  available.textContent = missing.length ? 'Запрос превышает свободный остаток.' :
    'Свободно ' + quote.lines.map((line) => line.available + ' ' + line.label).join(' / ');
  shortages.hidden = missing.length === 0;
  shortages.replaceChildren(...missing.map((line) => {
    const item = document.createElement('li');
    item.textContent = line.label + ' — запрошено ' + line.quantity + ', доступно ' + line.available +
      ', не хватает ' + line.shortage;
    return item;
  }));
}

function renderQuoteError(message) {
  document.querySelector('#total').textContent = 'Нет расчёта';
  document.querySelector('#period').textContent = '';
  document.querySelector('#estimate-rows').replaceChildren();
  document.querySelector('#availability').textContent = message;
  document.querySelector('#shortages').hidden = true;
}

function scheduleQuote() {
  const generation = ++quoteGeneration;
  clearTimeout(pendingQuote);
  if (category !== 'vm') return;
  pendingQuote = setTimeout(async () => {
    try {
      const data = dataFromForm();
      const quantities = Object.fromEntries(quoteFields.map((key) => [key, data[key]]));
      const quote = await post('/api/estimate', quantities);
      if (generation === quoteGeneration) renderQuote(quote);
    } catch (error) {
      if (generation === quoteGeneration) renderQuoteError(error.message);
    }
  }, 120);
}

function setCategory(value) {
  category = value;
  for (const button of categoryButtons) button.setAttribute('aria-pressed', button.dataset.category === category);
  const isVm = category === 'vm';
  vmFields.hidden = vmFields.disabled = !isVm;
  purchaseFields.hidden = purchaseFields.disabled = isVm;
  softwareField.hidden = form.elements.software_action.disabled = category !== 'software';
  vmEstimate.hidden = !isVm;
  purchaseEstimate.hidden = isVm;
  document.querySelector('#tariff-period').hidden = !isVm;
  document.querySelector('#form-message').textContent = '';
  scheduleQuote();
}

function loadExample() {
  for (const [key, value] of Object.entries(examples[category])) form.elements[key].value = value;
  document.querySelector('#form-message').textContent = '';
  scheduleQuote();
}

for (const button of categoryButtons) button.addEventListener('click', () => setCategory(button.dataset.category));
document.querySelector('#example').addEventListener('click', loadExample);
form.addEventListener('input', (event) => {
  if (quoteFields.includes(event.target.name)) scheduleQuote();
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.querySelector('#form-message');
  const saveButton = document.querySelector('#save');
  saveButton.disabled = true;
  message.classList.remove('error');
  message.textContent = 'Сохраняем…';
  try {
    const saved = await post('/api/drafts', dataFromForm());
    message.textContent = 'Черновик №' + saved.id + ' сохранён.';
  } catch (error) {
    message.textContent = error.message;
    message.classList.add('error');
  } finally {
    saveButton.disabled = false;
  }
});

loadExample();
