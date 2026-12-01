import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Calculator } from 'lucide-react';

import { numericValue, postJson } from './api.js';

const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });
const rateFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});
const periods = { month: 'в месяц', year: 'в год' };

function formatRate(millirubles) {
  return millirubles === null ? '—' : rateFormat.format(millirubles / 1000);
}

function VmEstimate({ year, vcpu, ram_gb, hdd_gb }) {
  const [result, setResult] = useState(null);
  const amounts = [vcpu, ram_gb, hdd_gb].map(numericValue);
  const planningYear = numericValue(year);
  const validInputs = Number.isInteger(planningYear) && planningYear >= 2000 && planningYear <= 2100
    && amounts.every((value) => Number.isInteger(value) && value >= 0 && value <= 1_000_000)
    && amounts.some((value) => value > 0);

  useEffect(() => {
    if (!validInputs) return;
    const controller = new AbortController();
    const pending = setTimeout(async () => {
      try {
        const quote = await postJson('/api/estimate', {
          year: numericValue(year),
          vcpu: numericValue(vcpu),
          ram_gb: numericValue(ram_gb),
          hdd_gb: numericValue(hdd_gb),
        }, controller.signal);
        if (!controller.signal.aborted) setResult({ quote });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ error: error.message });
      }
    }, 120);

    return () => {
      clearTimeout(pending);
      controller.abort();
    };
  }, [validInputs, year, vcpu, ram_gb, hdd_gb]);

  const quote = validInputs ? result?.quote : null;
  const tariff = quote?.tariff;
  const lines = quote?.lines ?? [];
  const shortage = lines.filter((line) => line.shortage > 0);
  let total = 'Загрузка…';
  let availability = 'Проверяем ресурсы…';
  let tariffLabel = 'Предварительная оценка';
  let tariffNote = '';

  if (quote) {
    total = quote.total_kopecks === null ? 'Тариф не задан' : currency.format(quote.total_kopecks / 100);
    availability = shortage.length
      ? 'Заявку можно подать. Согласование и утверждение доступны после устранения дефицита.'
      : 'Свободно ' + lines.map((line) => line.available + ' ' + line.label).join(' / ');
    tariffLabel = tariff
      ? 'Ставки из опросника на ' + tariff.planning_year + ' год'
      : 'Для выбранного года нет ставок';
    tariffNote = tariff
      ? 'Месячный период принят для демонстрации.'
      : 'Остатки в пуле доступны отдельно от расчёта стоимости.';
  } else if (!validInputs) {
    total = '—';
    availability = 'Заполните объём ресурсов и год планирования.';
  } else if (result?.error) {
    total = 'Нет расчёта';
    availability = result.error;
  }

  return (
    <>
      <div className="estimate-head">
        <h2 id="estimate-title"><Calculator size={19} aria-hidden="true" /> Расчёт стоимости</h2>
        <p>{tariffLabel}</p>
      </div>
      <div aria-live="polite">
        <div className="total">
          <p>Оценка заявки</p>
          <motion.strong key={total} initial={{ opacity: .5, y: 4 }} animate={{ opacity: 1, y: 0 }}>{total}</motion.strong>
          {tariff && <small>{periods[tariff.period]}</small>}
        </div>
        <table>
          <thead><tr><th scope="col">Ресурс</th><th scope="col">Ставка, ₽</th><th scope="col">Сумма, ₽</th></tr></thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td>{formatRate(line.rate_millirubles)}</td>
                <td>{formatRate(line.line_millirubles)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className={shortage.length ? 'capacity capacity-shortage' : 'capacity'}>
          <h3>Доступность в тестовом пуле</h3>
          <p>{availability}</p>
          {shortage.length > 0 && (
            <ul>
              {shortage.map((line) => (
                <li key={line.label}>
                  {line.label} — запрошено {line.quantity}, доступно {line.available}, не хватает {line.shortage}
                </li>
              ))}
            </ul>
          )}
        </div>
        {tariffNote && <p className="estimate-note">{tariffNote}</p>}
      </div>
    </>
  );
}

export default function EstimatePanel({ category, fields }) {
  return (
    <aside className="estimate" aria-labelledby="estimate-title">
      {category === 'vm' ? (
        <VmEstimate year={fields.year} vcpu={fields.vcpu} ram_gb={fields.ram_gb} hdd_gb={fields.hdd_gb} />
      ) : (
        <>
          <div className="estimate-head">
            <h2 id="estimate-title"><Calculator size={19} aria-hidden="true" /> Расчёт стоимости</h2>
          </div>
          <p className="estimate-note">Стоимость закупки уточняется после рассмотрения заявки.</p>
        </>
      )}
    </aside>
  );
}
