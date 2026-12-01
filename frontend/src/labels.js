import { Layers3, Monitor, Server } from 'lucide-react';

export const categories = [
  ['vm', 'Виртуальные ресурсы'],
  ['equipment', 'Оборудование'],
  ['software', 'ПО'],
];

export const categoryLabels = Object.fromEntries(categories);
export const categoryIcons = { vm: Server, equipment: Monitor, software: Layers3 };
export const roleLabels = {
  author: 'Руководитель подразделения',
  owner: 'Владелец ресурса',
  approver: 'Утверждающий',
  executor: 'Исполнитель ИТ',
};
export const statusLabels = {
  draft: 'Черновик', review: 'На согласовании', revision: 'На доработке', approval: 'На утверждении',
  approved: 'Утверждена', in_progress: 'В работе', fulfilled: 'Исполнена', closed: 'Закрыта',
  rejected: 'Отклонена', cancelled: 'Отменена',
};
export const actionLabels = {
  submit: 'Подать заявку', resubmit: 'Подать повторно', agree: 'Согласовать', approve: 'Утвердить',
  approve_exception: 'Одобрить исключение',
  return: 'Вернуть на доработку', reject: 'Отклонить', start: 'Взять в работу', fulfill: 'Зафиксировать исполнение',
  close: 'Подтвердить и закрыть', cancel: 'Отменить заявку',
};
export const eventLabels = {
  created: 'Создан черновик', submit: 'Заявка подана', resubmit: 'Заявка подана повторно',
  agree: 'Согласовано', approve: 'Утверждено', return: 'Возврат на доработку', reject: 'Отклонено',
  approve_exception: 'Исключение одобрено',
  start: 'Взято в работу', fulfill: 'Исполнение зафиксировано', close: 'Заявка закрыта', cancel: 'Заявка отменена',
};
export const resources = [['vcpu', 'vCPU, шт.'], ['ram_gb', 'RAM, ГБ'], ['hdd_gb', 'HDD, ГБ']];

const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });

export function price(kopecks, period) {
  if (kopecks === null) return 'Оценка ожидается';
  const suffix = { month: ' в месяц', year: ' в год' }[period] ?? '';
  return rubles.format(kopecks / 100) + suffix;
}
