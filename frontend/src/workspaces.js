import { ArrowDownToLine, CheckCheck, ShieldCheck, UserRound } from 'lucide-react';

import authorArt from './assets/workflow-cubes.webp';
import ownerArt from './assets/workflow-owner.webp';
import approverArt from './assets/workflow-approver.webp';
import executorArt from './assets/workflow-executor.webp';

export const workspaces = {
  author: {
    icon: UserRound,
    art: authorArt,
  },
  owner: {
    icon: ShieldCheck,
    art: ownerArt,
    tab: 'На согласовании',
    title: 'Согласование заявок',
    description: 'Проверьте потребность и доступные ресурсы. Согласуйте заявку или верните её на доработку.',
    openLabel: 'Проверить заявку',
    empty: 'Сейчас нет заявок на согласовании.',
    actionTitle: 'Решение владельца ресурса',
  },
  approver: {
    icon: CheckCheck,
    art: approverArt,
    tab: 'На утверждении',
    title: 'Утверждение заявок',
    description: 'Рассмотрите согласованные заявки. При утверждении ВМ система резервирует ресурсы.',
    openLabel: 'Рассмотреть заявку',
    empty: 'Сейчас нет заявок на утверждении.',
    actionTitle: 'Решение по утверждению',
  },
  executor: {
    icon: ArrowDownToLine,
    art: executorArt,
    tab: 'К исполнению',
    title: 'Исполнение заявок',
    description: 'Возьмите утверждённые заявки в работу и зафиксируйте фактическую выдачу.',
    openLabel: 'Открыть заявку',
    empty: 'Сейчас нет заявок к исполнению.',
    actionTitle: 'Исполнение заявки',
  },
};
