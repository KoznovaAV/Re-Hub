export const letterTemplates = [
  { value: 'missed', label: 'После недозвона' },
  { value: 'followup', label: 'После успешного звонка' },
  { value: 'agenda', label: 'Повестка встречи' },
];

export function draftLetter(template, { client, period, periodLabel, formatDate, author, contact }) {
  const company = `${client.name} (КЦР ${client.externalId})`;
  const subjectPrefix = {
    missed: 'Передача оригиналов документов',
    followup: 'Итоги звонка о передаче документов',
    agenda: 'Повестка встречи по передаче документов',
  }[template];
  const promised = client.events.find(event => event.type === 'call' && event.period === period && event.promise)?.promise;
  const introduction = contact ? `Добрый день, ${contact}!` : 'Добрый день!';
  const paragraphs = {
    missed: [
      `Пытались связаться с вами по телефону, чтобы обсудить передачу оригиналов документов по выпущенным сертификатам. Просим проверить документы за период «${periodLabel}» и сообщить, когда сможете их передать.`,
      'Если нужна помощь с описью или отправкой, ответьте на это письмо.',
    ],
    followup: [
      `Спасибо за разговор. Подтверждаю договорённость по передаче оригиналов документов за период «${periodLabel}».`,
      promised ? `Согласованный срок — ${formatDate(promised)}.` : 'Пожалуйста, подтвердите срок передачи ответным письмом.',
      'Если сроки изменятся или возникнут вопросы по отправке, напишите в этой переписке.',
    ],
    agenda: [
      `Направляю повестку встречи по передаче оригиналов документов за период «${periodLabel}».`,
      '1. Уточним, какие документы осталось передать.\n2. Разберём оформление описи и отправку.\n3. Согласуем срок и ответим на вопросы.',
      'Предложите удобное время для встречи.',
    ],
  }[template];
  return {
    subject: `${subjectPrefix} — ${company}`,
    body: [introduction, ...paragraphs, author ? `С уважением,\n${author}` : 'С уважением,\nКоманда КЦР'].join('\n\n'),
  };
}
